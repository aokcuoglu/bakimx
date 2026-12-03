import { describe, expect, test } from "bun:test"
import { visibleOfferRequest, type OfferRequestState } from "./supplier-offer-request"

const stored: OfferRequestState = { partNo: "A1", session: 1, result: { status: "no_match", normalizedPartNo: "A1" } }

describe("visibleOfferRequest", () => {
  test("same part and session shows the result", () => {
    expect(visibleOfferRequest(stored, "A1", 1)).toBe(stored)
  })
  test("reopen (new session) for the same part starts from loading", () => {
    expect(visibleOfferRequest(stored, "A1", 2)).toBeNull()
  })
  test("different part is not shown", () => {
    expect(visibleOfferRequest(stored, "B2", 1)).toBeNull()
  })
  test("no request is loading", () => {
    expect(visibleOfferRequest(null, "A1", 1)).toBeNull()
  })
})
