import { describe, expect, test } from "bun:test"
import { isPassportTokenExpired } from "@/lib/passport/expiry"

describe("isPassportTokenExpired (#1388)", () => {
  const expiresAt = new Date("2027-01-31T20:59:59.999Z")
  test("son milisaniyede hâlâ geçerli", () => {
    expect(isPassportTokenExpired(expiresAt, new Date("2027-01-31T20:59:59.999Z"))).toBe(false)
  })
  test("bir milisaniye sonra (İstanbul 00:00) dolmuş", () => {
    expect(isPassportTokenExpired(expiresAt, new Date("2027-01-31T21:00:00.000Z"))).toBe(true)
  })
  test("süre yoksa hiç dolmaz", () => {
    expect(isPassportTokenExpired(null)).toBe(false)
    expect(isPassportTokenExpired(undefined)).toBe(false)
  })
})
