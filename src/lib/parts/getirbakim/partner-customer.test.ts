import { describe, expect, test } from "bun:test"
import {
  PARTNER_CUSTOMER_ID_HEADER,
  partnerCustomerHeaders,
  partnerCustomerId,
} from "./partner-customer"

/**
 * #1205: GetirBakım fiyatı atölye başına verir; atölye kimliği
 * `X-Partner-Customer-Id` başlığıyla gider. Beklenmeyen biçimde başlık hiç
 * gönderilmez (fail-soft) — telefon numarasına benzeyen değer dışarı çıkmaz.
 */

const CUID = "cm3k9x2ab0001qz8f7h6t5r4e"

describe("partnerCustomerId", () => {
  test("cuid geçer", () => {
    expect(partnerCustomerId(CUID)).toBe(CUID)
  })

  test("biçim dışı değerler reddedilir", () => {
    expect(partnerCustomerId("a".repeat(64))).toBe("a".repeat(64))
    expect(partnerCustomerId("a".repeat(65))).toBeNull()
    expect(partnerCustomerId("-abc")).toBeNull()
    expect(partnerCustomerId("ab c")).toBeNull()
    expect(partnerCustomerId("")).toBeNull()
  })

  test("telefon numarasına benzeyen değer reddedilir", () => {
    expect(partnerCustomerId("5551234567")).toBeNull()
    expect(partnerCustomerId("555-123-45-67")).toBeNull()
    expect(partnerCustomerId("90555123456")).toBeNull()
    expect(partnerCustomerId("905551234567")).toBeNull()
  })

  test("10–12 hane dışındaki sayılar geçer", () => {
    expect(partnerCustomerId("123456789")).toBe("123456789")
    expect(partnerCustomerId("1234567890123")).toBe("1234567890123")
  })
})

describe("partnerCustomerHeaders", () => {
  test("geçerli kimlikte tek başlık", () => {
    expect(partnerCustomerHeaders(CUID)).toEqual({ [PARTNER_CUSTOMER_ID_HEADER]: CUID })
    expect(PARTNER_CUSTOMER_ID_HEADER).toBe("X-Partner-Customer-Id")
  })

  test("reddedilen kimlikte başlık yok, fırlatmaz", () => {
    expect(partnerCustomerHeaders("5551234567")).toEqual({})
    expect(partnerCustomerHeaders("ab c")).toEqual({})
    expect(partnerCustomerHeaders("-abc")).toEqual({})
  })
})
