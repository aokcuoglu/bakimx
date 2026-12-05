import { describe, expect, test } from "bun:test"
import { PermissionError, SeatLimitError } from "@/lib/rbac"
import { PlanFeatureLockedError, PlanWriteLockedError } from "@/lib/plan"
import {
  AccountDeactivatedError,
  InternalWorkshopAccessError,
  PasswordChangeRequiredError,
  TechnicianApiForbiddenError,
  UnauthenticatedError,
} from "@/lib/auth-errors"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { gateActionResultResponse } from "@/lib/api-errors"
import { gateActionError, gateOkFalse, isGateActionError, resolveGate } from "./action-gate-result"

const recognised: [string, unknown, string][] = [
  ["yetki", new PermissionError("records.create"), "permission_denied"],
  ["plan kilidi", new PlanWriteLockedError("Plan süresi doldu", "expired"), "plan_locked"],
  ["özellik kilidi", new PlanFeatureLockedError("vin"), "feature_locked"],
  ["geçici şifre", new PasswordChangeRequiredError(), "password_change_required"],
  ["iç hesap", new InternalWorkshopAccessError(), "internal_account"],
  ["teknisyen API kapısı", new TechnicianApiForbiddenError(), "permission_denied"],
  ["koltuk sınırı", new SeatLimitError("starter", 1, 1), "seat_limit"],
]

describe("gateActionError", () => {
  for (const [name, err, code] of recognised) {
    test(`${name} kapı hatası okunur mesaj + code ile sonuca çevrilir`, () => {
      const result = gateActionError(err)
      expect(result).not.toBeNull()
      expect(result?.code).toBe(code as never)
      expect(result?.error).toBe((err as Error).message)
      expect(result?.gate).toBe(true)
      expect(isGateActionError(result)).toBe(true)
    })
  }

  test("plan kilidi lockReason'ı taşır", () => {
    expect(gateActionError(new PlanWriteLockedError("x", "expired"))?.lockReason).toBe("expired")
  })

  test("kapalı şube, pasif hesap, oturumsuzluk ve sıradan hata çevrilmez (hata sınırı kurtarır)", () => {
    expect(gateActionError(new BranchClosedError())).toBeNull()
    expect(gateActionError(new AccountDeactivatedError())).toBeNull()
    expect(gateActionError(new UnauthenticatedError())).toBeNull()
    expect(gateActionError(new Error("beklenmeyen"))).toBeNull()
    expect(gateActionError("metin")).toBeNull()
  })

  test("isGateActionError sıradan { error } sonucunu kapı sonucu saymaz", () => {
    expect(isGateActionError({ error: "Geçersiz bilgiler" })).toBe(false)
    expect(isGateActionError(null)).toBe(false)
  })
})

describe("resolveGate", () => {
  test("başarıda değeri döndürür", async () => {
    const gate = await resolveGate(async () => ({ user: "u" }))
    expect(gate).toEqual({ ok: true, value: { user: "u" } })
  })

  test("kapı hatasını fırlatmak yerine sonuç olarak döndürür", async () => {
    const gate = await resolveGate(async () => {
      throw new PlanWriteLockedError("Salt-okunur mod", "expired")
    })
    expect(gate.ok).toBe(false)
    if (!gate.ok) expect(gate.result.code).toBe("plan_locked")
  })

  test("tanınmayan hatayı yeniden fırlatır", async () => {
    await expect(
      resolveGate(async () => {
        throw new Error("db çöktü")
      })
    ).rejects.toThrow("db çöktü")
  })

  test("Next akış hatası (redirect/notFound benzeri) geçer", async () => {
    const redirectLike = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/x;307;" })
    await expect(
      resolveGate(async () => {
        throw redirectLike
      })
    ).rejects.toBe(redirectLike)
  })
})

describe("gateActionResultResponse", () => {
  test("route'ta eski HTTP sözleşmesini geri kurar", async () => {
    const seat = gateActionError(new SeatLimitError("starter", 1, 1))
    const plan = gateActionError(new PlanWriteLockedError("Kilitli", "expired"))
    if (!seat || !plan) throw new Error("çevrilmedi")
    const seatRes = gateActionResultResponse(seat)
    expect(seatRes.status).toBe(409)
    expect(await seatRes.json()).toMatchObject({ code: "seat_limit" })
    const planRes = gateActionResultResponse(plan)
    expect(planRes.status).toBe(403)
    expect(await planRes.json()).toMatchObject({ code: "plan_locked", lockReason: "expired" })
  })
})

describe("gateOkFalse", () => {
  test("ok ayrımlı sonuca uyar ve kapı sonucu olarak tanınmaya devam eder", () => {
    const plan = gateActionError(new PlanWriteLockedError("Kilitli", "expired"))
    if (!plan) throw new Error("çevrilmedi")
    const result = gateOkFalse(plan)
    expect(result).toMatchObject({ ok: false, error: "Kilitli", code: "plan_locked", gate: true, lockReason: "expired" })
    expect(isGateActionError(result)).toBe(true)
  })
})
