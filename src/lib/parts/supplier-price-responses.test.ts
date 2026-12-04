import { describe, expect, test } from "bun:test"
import { UserFacingError } from "@/lib/user-error"
import { contractQuote } from "@/lib/external-procurement/contract-v2.fixtures"
import {
  isQuoteExpired, readCancellationResponse, readOfferResponse, readPurchaseResponse, readQuoteResponse, SupplierResponseError,
} from "./supplier-price-responses"

const offer = {
  selectedOfferId: "offer-1", supplierDisplayName: "Tedarikçi", informationalPriceKurus: 100,
  currency: "TRY", vatRateBps: 2000, availability: "IN_STOCK", stockQty: 2, lastSyncedAt: null,
}
const product = {
  sourceProductId: "product-1", brandName: "Marka",
  manufacturerPartNumber: { value: "103803", normalized: "103803" }, discountBps: 1000, offers: [offer],
}
const { contractVersion: _contractVersion, ...quote } = contractQuote

describe("supplier price endpoint responses", () => {
  test("distinguishes an unconfigured catalog from a real no-match response", async () => {
    await expect(readOfferResponse(Response.json({ status: "not_configured", normalizedPartNo: "CU29007" })))
      .resolves.toEqual({ status: "not_configured", normalizedPartNo: "CU29007" })
    await expect(readOfferResponse(Response.json({ status: "no_match", normalizedPartNo: "CU29007" })))
      .resolves.toEqual({ status: "no_match", normalizedPartNo: "CU29007" })
  })

  test("preserves valid offer, quote and purchase success contracts", async () => {
    await expect(readOfferResponse(Response.json({ status: "matched", normalizedPartNo: "103803", products: [product] })))
      .resolves.toEqual({ status: "matched", normalizedPartNo: "103803", products: [product] })
    await expect(readQuoteResponse(Response.json({ quote }))).resolves.toEqual(quote)
    await expect(readPurchaseResponse(Response.json({ procurement: { id: "local-1", externalOrderId: "remote-1", partnerStatus: "REQUESTED" } }, { status: 201 })))
      .resolves.toBeUndefined()
  })

  test("relays GetirBakım's partner discount as given and defaults it to 0 when absent (#760)", async () => {
    const { discountBps: _discountBps, ...withoutDiscount } = product
    const result = await readOfferResponse(Response.json({ status: "matched", normalizedPartNo: "103803", products: [withoutDiscount] }))
    expect(result.status === "matched" && result.products[0].discountBps).toBe(0)
    const discounted = await readOfferResponse(Response.json({ status: "matched", normalizedPartNo: "103803", products: [product] }))
    expect(discounted.status === "matched" && discounted.products[0].discountBps).toBe(1000)
    // Informational offer prices are not touched: the discount lives in the binding quote.
    expect(discounted.status === "matched" && discounted.products[0].offers[0].informationalPriceKurus).toBe(100)
  })

  test("treats a quote at or past its expiry (or with an unreadable expiry) as expired (#760)", () => {
    const now = Date.parse("2026-11-21T10:00:00.000Z")
    expect(isQuoteExpired({ expiresAt: "2026-11-21T10:14:59.000Z" }, now)).toBe(false)
    expect(isQuoteExpired({ expiresAt: "2026-11-21T10:00:00.000Z" }, now)).toBe(true)
    expect(isQuoteExpired({ expiresAt: "2026-11-21T09:59:00.000Z" }, now)).toBe(true)
    expect(isQuoteExpired({ expiresAt: "not-a-date" }, now)).toBe(true)
  })

  test("keeps the v2.0 shipping total and rejects the 1.0 quote shape", async () => {
    await expect(readQuoteResponse(Response.json({ quote: contractQuote }))).resolves.toMatchObject({ totals: { shippingKurus: 5000, grossKurus: 36200 } })
    await expect(readQuoteResponse(Response.json({ quote: {
      bindingNetKurus: 100, bindingVatKurus: 20, bindingGrossKurus: 120, unitNetKurus: 100,
      currency: "TRY", policyVersion: "v1", expiresAt: "2026-08-22T20:00:00Z", confirmationToken: "opaque",
    } }))).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })

  test("reads cancel answers and surfaces final DELETE conflicts", async () => {
    await expect(readCancellationResponse(Response.json({ cancellation: "REQUESTED", procurement: { status: "CONFIRMED" } })))
      .resolves.toEqual({ cancellation: "REQUESTED", procurement: { status: "CONFIRMED" } })
    const error = await readCancellationResponse(Response.json({ error: "Sipariş kargoya verildi; iptal edilemez.", code: "ORDER_ALREADY_SHIPPED" }, { status: 409 })).catch((caught) => caught)
    expect(error).toBeInstanceOf(SupplierResponseError)
    expect(error).toBeInstanceOf(UserFacingError)
    expect(error).toMatchObject({ code: "ORDER_ALREADY_SHIPPED" })
  })

  test("accepts an idempotent purchase replay after operator confirmation or shipment", async () => {
    for (const partnerStatus of ["CONFIRMED", "SHIPPED"] as const) {
      await expect(readPurchaseResponse(Response.json({ procurement: {
        id: "local-1", externalOrderId: "remote-1", partnerStatus,
      } }))).resolves.toBeUndefined()
    }
  })

  test.each([
    ["offer", () => readOfferResponse(Response.json({ status: "matched", normalizedPartNo: "103803" }))],
    ["quote", () => readQuoteResponse(Response.json({ quote: {} }))],
    ["purchase", () => readPurchaseResponse(Response.json({ procurement: {} }, { status: 201 }))],
  ])("fails closed for a wrong-shape %s success response", async (_name, read) => {
    await expect(read()).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })

  test.each([
    { status: "matched", normalizedPartNo: "103803", products: [{ ...product, offers: [] }] },
    { status: "no_offers", normalizedPartNo: "103803", products: [product] },
  ])("fails closed for an offer status/products mismatch", async (body) => {
    await expect(readOfferResponse(Response.json(body))).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })

  test.each([
    ["non-JSON", new Response("<html>gateway</html>", { status: 200, headers: { "content-type": "text/html" } })],
    ["malformed JSON", new Response("not-json", { status: 200, headers: { "content-type": "application/json" } })],
  ])("does not leak raw body or parser details for %s", async (_name, response) => {
    const error = await readQuoteResponse(response.clone()).catch((caught) => caught)
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toContain("Sunucudan geçersiz yanıt alındı")
    expect(error.message).not.toContain("gateway")
    expect(error.message).not.toContain("JSON")
  })

  test.each([
    ["offer", () => readOfferResponse(Response.json({ status: "upstream_error", normalizedPartNo: "103803" }, { status: 502 }))],
    ["quote", () => readQuoteResponse(Response.json({ error: "Fiyat alınamadı." }, { status: 409 }))],
    ["purchase", () => readPurchaseResponse(Response.json({ error: "Yeniden onaylayın.", code: "QUOTE_CHANGED" }, { status: 409 }))],
  ])("returns a controlled error for a valid non-2xx %s response", async (_name, read) => {
    await expect(read()).rejects.toBeInstanceOf(SupplierResponseError)
  })

  test("preserves a validated reconfirmation code", async () => {
    const error = await readPurchaseResponse(Response.json({ error: "Yeniden onaylayın.", code: "QUOTE_CHANGED" }, { status: 409 })).catch((caught) => caught)
    expect(error).toBeInstanceOf(SupplierResponseError)
    expect(error.code).toBe("QUOTE_CHANGED")
  })

  test("fails closed for a malformed non-2xx envelope", async () => {
    await expect(readPurchaseResponse(Response.json({ error: 42 }, { status: 502 }))).rejects.toThrow("Sunucudan geçersiz yanıt alındı")
  })
})

describe("readOfferResponse failures", () => {
  test("502 upstream_error without error text keeps the full retry hint", async () => {
    const error = await readOfferResponse(Response.json({ status: "upstream_error" }, { status: 502 })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(SupplierResponseError)
    expect((error as Error).message).toBe("Teklifler şu anda alınamıyor. Daha sonra yeniden deneyin.")
  })

  test("502 with a Turkish error text surfaces that text", async () => {
    await expect(readOfferResponse(Response.json({ error: "Katalog geçici olarak kapalı" }, { status: 502 }))).rejects.toThrow("Katalog geçici olarak kapalı")
  })
})
