import { describe, expect, test } from "bun:test"
import { gateCtaFor, isNextRedirectError } from "./action-client-error"

describe("gateCtaFor", () => {
  test("plan ve özellik kilidi paketlere götürür", () => {
    for (const code of ["plan_locked", "feature_locked"]) {
      expect(gateCtaFor(code)?.href).toBe("/settings/plans")
    }
  })

  test("koltuk sınırında CTA yok — mesaj iletişimi söyler, paket bağlantısı çelişirdi", () => {
    expect(gateCtaFor("seat_limit")).toBeNull()
  })

  test("onay bekleyen ya da reddedilen plan kilidinde CTA yok", () => {
    expect(gateCtaFor("plan_locked", "pending")).toBeNull()
    expect(gateCtaFor("plan_locked", "rejected")).toBeNull()
    expect(gateCtaFor("plan_locked", "trial_expired")?.href).toBe("/settings/plans")
    expect(gateCtaFor("plan_locked", null)?.href).toBe("/settings/plans")
  })

  test("geçici şifre hesap ayarlarına götürür", () => {
    expect(gateCtaFor("password_change_required")?.href).toBe("/settings/account")
  })

  test("CTA'sız ya da bilinmeyen kod null döner", () => {
    expect(gateCtaFor("permission_denied")).toBeNull()
    expect(gateCtaFor(undefined)).toBeNull()
  })
})

describe("isNextRedirectError", () => {
  test("redirect digest'ini tanır", () => {
    const err = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/reminders;307;" })
    expect(isNextRedirectError(err)).toBe(true)
  })

  test("sıradan hata ve ilkel değerleri tanımaz", () => {
    expect(isNextRedirectError(new Error("x"))).toBe(false)
    expect(isNextRedirectError("NEXT_REDIRECT;")).toBe(false)
    expect(isNextRedirectError(null)).toBe(false)
  })
})
