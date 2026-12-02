import { describe, expect, test } from "bun:test"
import {
  passportLinkDefaults,
  passportLinkPayload,
  passportLinkSchema,
} from "./vehicle-passport"

describe("passportLinkSchema", () => {
  test("varsayılanlar geçerli", () => {
    expect(passportLinkSchema.safeParse(passportLinkDefaults).success).toBe(true)
  })

  test("geçersiz tarih ve uzun etiket reddedilir", () => {
    expect(passportLinkSchema.safeParse({ ...passportLinkDefaults, expiresAt: "yarın" }).success).toBe(false)
    expect(passportLinkSchema.safeParse({ ...passportLinkDefaults, label: "x".repeat(101) }).success).toBe(false)
  })

  test("geçerli tarih kabul edilir", () => {
    expect(passportLinkSchema.safeParse({ ...passportLinkDefaults, expiresAt: "2027-01-31" }).success).toBe(true)
  })
})

describe("passportLinkPayload", () => {
  test("boş etiket/tarih undefined olur, görünürlük aynen geçer", () => {
    expect(passportLinkPayload(passportLinkDefaults)).toEqual({
      label: undefined,
      expiresAt: undefined,
      showServiceHistory: true,
      showWorkOrders: true,
      showDamages: true,
      showPhotos: true,
      showReminders: true,
      showPaymentStatus: false,
    })
  })

  test("dolu değerler korunur", () => {
    const p = passportLinkPayload({ ...passportLinkDefaults, label: "Müşteri", expiresAt: "2027-01-31" })
    expect(p.label).toBe("Müşteri")
    expect(p.expiresAt).toBe("2027-01-31")
  })
})
