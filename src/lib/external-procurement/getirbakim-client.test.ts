import { describe, expect, spyOn, test } from "bun:test"
import { GetirBakimClient } from "./getirbakim-client"
import { contractOrder, contractOrderWithCustomerRef, contractQuote, contractShippingAddress, OFFER_ID } from "./contract-v2.fixtures"
import { ProcurementProviderError } from "./types"

const CUSTOMER_ID = "cmworkshop0000000000000a"

const createInput = {
  customerId: CUSTOMER_ID,
  idempotencyKey: "0f8fad5b-d9cb-469f-a165-70867728950e",
  confirmationToken: "opaque-confirmation-token",
  lines: [{ selectedOfferId: OFFER_ID, quantity: 2, expectedUnitNetKurus: 13000 }],
  shippingAddress: contractShippingAddress,
}

function capture(response: () => Response) {
  const requests: Request[] = []
  const client = new GetirBakimClient("https://partner.test", "secret", async (input, init) => {
    requests.push(new Request(input, init))
    return response()
  })
  return { client, requests }
}

describe("GetirBakimClient (contract v2.0)", () => {
  test("quotes multi-line bodies and returns the binding v2.0 quote", async () => {
    const { client, requests } = capture(() => Response.json({ quote: contractQuote }))
    await expect(client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 2 }], CUSTOMER_ID)).resolves.toEqual(contractQuote)
    expect(new URL(requests[0].url).pathname).toBe("/api/partner/v1/order-quotes")
    expect(requests[0].method).toBe("POST")
    expect(await requests[0].json()).toEqual({ lines: [{ selectedOfferId: OFFER_ID, quantity: 2 }] })
  })

  test("quotes are always live and pass GetirBakım's discounted unit price through untouched (#760)", async () => {
    const discounted = {
      ...contractQuote,
      lines: [{ ...contractQuote.lines[0], unitNetKurus: 11700, lineNetKurus: 23400, lineVatKurus: 4680, lineGrossKurus: 28080 }],
      totals: { netKurus: 23400, vatKurus: 4680, shippingKurus: 5000, grossKurus: 33080 },
    }
    const inits: RequestInit[] = []
    const client = new GetirBakimClient("https://partner.test", "secret", async (_input, init) => {
      inits.push(init ?? {})
      return Response.json({ quote: discounted })
    })
    const quote = await client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 2 }], CUSTOMER_ID)
    expect(quote.lines[0].unitNetKurus).toBe(11700)
    expect(quote.totals).toEqual(discounted.totals)
    expect(inits[0].cache).toBe("no-store")
  })

  test("refuses line sets the contract would refuse, before any request", async () => {
    const { client, requests } = capture(() => Response.json({ quote: contractQuote }))
    for (const lines of [
      [],
      [{ selectedOfferId: OFFER_ID, quantity: 100 }],
      [{ selectedOfferId: OFFER_ID, quantity: 1 }, { selectedOfferId: OFFER_ID, quantity: 2 }],
      Array.from({ length: 21 }, (_, index) => ({ selectedOfferId: `offer_${index}`, quantity: 1 })),
    ]) {
      await expect(client.quoteOrder(lines, CUSTOMER_ID)).rejects.toMatchObject({ code: "VALIDATION_ERROR", retryable: false })
    }
    expect(requests).toHaveLength(0)
  })

  test("rejects a 1.0 quote shape", async () => {
    const { client } = capture(() => Response.json({ quote: {
      selectedOfferId: OFFER_ID, quantity: 1, bindingNetKurus: 1000, bindingVatKurus: 200, bindingGrossKurus: 1200,
      unitNetKurus: 1000, currency: "TRY", policyVersion: "v1", expiresAt: "2026-08-21T21:00:00.000Z", confirmationToken: "t",
    } }))
    await expect(client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 1 }], CUSTOMER_ID)).rejects.toMatchObject({ code: "INVALID_PROVIDER_RESPONSE" })
  })

  test("sends the contract's order body with the address; customerId travels only as a header (#1205)", async () => {
    const { client, requests } = capture(() => Response.json({ order: contractOrder, replayed: false }, { status: 201 }))
    const result = await client.createOrder({ ...createInput, note: "  İş emri 42  " })
    expect(result).toMatchObject({ replayed: false, order: { id: contractOrder.id, status: "REQUESTED", totals: { shippingKurus: 5000 } } })
    const request = requests[0]
    expect(new URL(request.url).pathname).toBe("/api/partner/v1/orders")
    expect(request.headers.get("authorization")).toBe("Bearer secret")
    expect(request.headers.get("idempotency-key")).toBe(createInput.idempotencyKey)
    expect(request.headers.get("x-partner-customer-id")).toBe(CUSTOMER_ID)
    const body = await request.json() as Record<string, unknown>
    expect(body).not.toHaveProperty("customerId")
    expect(JSON.stringify(body)).not.toContain(CUSTOMER_ID)
    expect(body).toEqual({
      confirmationToken: "opaque-confirmation-token",
      lines: [{ selectedOfferId: OFFER_ID, quantity: 2, expectedUnitNetKurus: 13000 }],
      shippingAddress: contractShippingAddress,
      note: "İş emri 42",
    })
  })

  test("quote and order carry the same X-Partner-Customer-Id; reads and cancel carry none (#1205)", async () => {
    const quoted = capture(() => Response.json({ quote: contractQuote }))
    await quoted.client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 2 }], CUSTOMER_ID)
    const ordered = capture(() => Response.json({ order: contractOrder, replayed: false }, { status: 201 }))
    await ordered.client.createOrder(createInput)
    expect(quoted.requests[0].headers.get("x-partner-customer-id")).toBe(CUSTOMER_ID)
    expect(ordered.requests[0].headers.get("x-partner-customer-id")).toBe(CUSTOMER_ID)
    expect(new URL(quoted.requests[0].url).search).toBe("")

    const read = capture(() => Response.json({ order: contractOrder }))
    await read.client.getOrder(contractOrder.id)
    await read.client.getOrderByIdempotencyKey("attempt-1")
    const cancelled = { ...contractOrder, status: "CANCELLED", cancelledBy: "PARTNER", cancelledAt: "2026-11-18T10:05:00.000Z" }
    const cancel = capture(() => Response.json({ order: cancelled, cancellation: "CANCELLED" }))
    await cancel.client.cancelOrder(contractOrder.id)
    for (const request of [...read.requests, ...cancel.requests]) {
      expect(request.headers.get("x-partner-customer-id")).toBeNull()
    }
  })

  test("omits the customer header when the id is not an expected identifier (#1205)", async () => {
    const { client, requests } = capture(() => Response.json({ quote: contractQuote }))
    await client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 2 }], "5551234567")
    expect(requests[0].headers.get("x-partner-customer-id")).toBeNull()
  })

  test("omits empty optional fields from the strict order body", async () => {
    const { client, requests } = capture(() => Response.json({ order: contractOrder, replayed: true }))
    const { email: _email, postalCode: _postalCode, ...required } = contractShippingAddress
    await client.createOrder({ ...createInput, shippingAddress: { ...required, email: null, postalCode: null }, note: "  " })
    const body = await requests[0].json() as Record<string, unknown>
    expect(body).not.toHaveProperty("note")
    expect(body.shippingAddress).toEqual(required)
  })

  test("reads orders, shipments and cancellation requests", async () => {
    const shipped = {
      ...contractOrder, status: "SHIPPED",
      shipment: { carrier: "Yurtiçi Kargo", trackingNo: "123", trackingUrl: "https://kargo.test/123", shippedAt: "2026-11-19T08:00:00.000Z", deliveredAt: null },
      cancellationRequest: { status: "REJECTED", requestedAt: "2026-11-18T12:00:00.000Z", decidedAt: "2026-11-18T13:00:00.000Z" },
    }
    const { client } = capture(() => Response.json({ order: shipped }))
    await expect(client.getOrder(contractOrder.id)).resolves.toMatchObject({ status: "SHIPPED", shipment: { trackingNo: "123" }, cancellationRequest: { status: "REJECTED" } })
  })

  test("accepts orders with and without the optional customerRef (contract 2.5)", async () => {
    const without = capture(() => Response.json({ order: contractOrder }))
    expect((await without.client.getOrder(contractOrder.id)).customerRef).toBeUndefined()
    const withRef = capture(() => Response.json({ order: contractOrderWithCustomerRef }))
    await expect(withRef.client.getOrder(contractOrder.id)).resolves.toMatchObject({ customerRef: "cust-42" })
  })

  test("logs (ids only, no echo value) when the created order echoes another customerRef, and still returns it (#1347)", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {})
    try {
      const mismatch = capture(() => Response.json({ order: { ...contractOrder, customerRef: "someone-else" }, replayed: false }))
      await expect(mismatch.client.createOrder(createInput)).resolves.toMatchObject({ order: { id: contractOrder.id } })
      expect(warn).toHaveBeenCalledTimes(1)
      const logged = String(warn.mock.calls[0].join(" "))
      expect(logged).toContain(CUSTOMER_ID)
      expect(logged).toContain(contractOrder.id)
      expect(logged).not.toContain("someone-else")

      warn.mockClear()
      const match = capture(() => Response.json({ order: { ...contractOrder, customerRef: CUSTOMER_ID }, replayed: false }))
      await match.client.createOrder(createInput)
      expect(warn).not.toHaveBeenCalled()

      const absent = capture(() => Response.json({ order: contractOrder, replayed: false }))
      await absent.client.createOrder(createInput)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0].join(" "))).toContain("partner_customer_ref_missing")

      // A rejected id (phone-like) sends no header; an echo then is a mismatch, no echo is silent.
      warn.mockClear()
      const phoneLike = { ...createInput, customerId: "05321234567" }
      const noHeader = capture(() => Response.json({ order: contractOrder, replayed: false }))
      await noHeader.client.createOrder(phoneLike)
      expect(noHeader.requests[0].headers.get("x-partner-customer-id")).toBeNull()
      expect(warn).not.toHaveBeenCalled()
      const echoed = capture(() => Response.json({ order: { ...contractOrder, customerRef: "cust-42" }, replayed: false }))
      await echoed.client.createOrder(phoneLike)
      expect(echoed.requests[0].headers.get("x-partner-customer-id")).toBeNull()
      expect(String(warn.mock.calls[0].join(" "))).toContain("partner_customer_ref_mismatch")
    } finally {
      warn.mockRestore()
    }
  })

  test("tolerates the nullable address columns GetirBakım stores", async () => {
    const { client } = capture(() => Response.json({ order: { ...contractOrder, shippingAddress: { ...contractOrder.shippingAddress, province: null, district: null, addressLine: null } } }))
    await expect(client.getOrder(contractOrder.id)).resolves.toMatchObject({ shippingAddress: { province: "", district: "", addressLine: "" } })
  })

  test("maps DELETE answers to cancelled at once or requested", async () => {
    const cancelled = { ...contractOrder, status: "CANCELLED", cancelledBy: "PARTNER", cancelledAt: "2026-11-18T10:05:00.000Z" }
    const immediate = capture(() => Response.json({ order: cancelled, cancellation: "CANCELLED" }))
    await expect(immediate.client.cancelOrder(contractOrder.id)).resolves.toMatchObject({ cancellation: "CANCELLED", order: { status: "CANCELLED" } })
    expect(immediate.requests[0].method).toBe("DELETE")

    const pending = { ...contractOrder, status: "CONFIRMED", cancellationRequest: { status: "PENDING", requestedAt: "2026-11-18T11:00:00.000Z", decidedAt: null } }
    const requested = capture(() => Response.json({ order: pending, cancellation: "REQUESTED" }, { status: 202 }))
    await expect(requested.client.cancelOrder(contractOrder.id)).resolves.toMatchObject({ cancellation: "REQUESTED", order: { cancellationRequest: { status: "PENDING" } } })
  })

  test("fails closed on confidential fields or 1.0-only statuses", async () => {
    for (const order of [{ ...contractOrder, supplierCost: 1 }, { ...contractOrder, status: "RESERVATION_EXPIRED" }, { ...contractOrder, contractVersion: "1.0" }]) {
      const { client } = capture(() => Response.json({ order }))
      await expect(client.getOrder(contractOrder.id)).rejects.toBeInstanceOf(ProcurementProviderError)
    }
  })

  test("reads the contract's nested error details", async () => {
    const { client } = capture(() => Response.json({ error: {
      code: "CREDIT_LIMIT_EXCEEDED", message: "Limit exceeded",
      details: { limitKurus: 100000, openKurus: 90000, orderKurus: 36200 },
    } }, { status: 409 }))
    const error = await client.createOrder(createInput).catch((caught) => caught)
    expect(error).toMatchObject({ code: "CREDIT_LIMIT_EXCEEDED", status: 409, retryable: false, details: { limitKurus: 100000 } })
  })

  test("treats 429 and 5xx as retryable", async () => {
    for (const [status, code] of [[429, "RATE_LIMITED"], [503, "SUPPLIER_CHECK_UNAVAILABLE"]] as const) {
      const { client } = capture(() => Response.json({ error: { code, message: "retry" } }, { status }))
      await expect(client.createOrder(createInput)).rejects.toMatchObject({ code, retryable: true, status })
    }
  })

  test("does not retry a paused order intake", async () => {
    const paused = () => Response.json({ error: { code: "ORDER_INTAKE_PAUSED", message: "Order intake is paused" } }, { status: 503 })
    const { client } = capture(paused)
    await expect(client.createOrder(createInput)).rejects.toMatchObject({ code: "ORDER_INTAKE_PAUSED", retryable: false, status: 503 })
    await expect(client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 1 }], CUSTOMER_ID)).rejects.toMatchObject({ code: "ORDER_INTAKE_PAUSED", retryable: false, status: 503 })
  })

  test("reconciles a timed-out create by the same key and treats only ORDER_NOT_FOUND as absent", async () => {
    const found = capture(() => Response.json({ order: contractOrder }))
    await expect(found.client.getOrderByIdempotencyKey("attempt/1")).resolves.toMatchObject({ id: contractOrder.id })
    expect(new URL(found.requests[0].url).pathname).toBe("/api/partner/v1/orders/by-key/attempt%2F1")

    const missing = capture(() => Response.json({ error: { code: "ORDER_NOT_FOUND", message: "Order not found" } }, { status: 404 }))
    await expect(missing.client.getOrderByIdempotencyKey("attempt-2")).resolves.toBeNull()
  })

  test.each([
    new Response("<html>gateway failure</html>", { status: 502, headers: { "content-type": "text/html" } }),
    new Response("not-json", { status: 200, headers: { "content-type": "application/json" } }),
  ])("fails closed with a controlled provider error for a non-JSON response", async (response) => {
    const client = new GetirBakimClient("https://partner.test", "secret", async () => response.clone())
    const error = await client.quoteOrder([{ selectedOfferId: OFFER_ID, quantity: 1 }], CUSTOMER_ID).catch((caught) => caught)
    expect(error).toBeInstanceOf(ProcurementProviderError)
    expect(error).not.toBeInstanceOf(SyntaxError)
  })
})
