import { describe, expect, it } from "bun:test"
import { BRANCH_CLOSED_WRITE_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"
import { PlanFeatureLockedError } from "@/lib/plan"
import { InternalWorkshopAccessError, PasswordChangeRequiredError } from "@/lib/auth-errors"
import { PermissionError } from "@/lib/rbac"
import { bakimxWriteGuardResponse } from "./bakimx-write-guard-response"

/**
 * #1242 — `bakimxWriteGuardResponse` yanıt gövdeleri sabitlenir. İstemci
 * (`createBakimxOrder`, bakimx-client.ts) yalnız `error`u okur. Eşleme
 * `gateErrorResponse` üzerine kurulurken `feature_locked`, `branch_closed`,
 * rol reddi ve yedek 403 gövdeleri aynı kaldı; plan kilidi ve geçici şifre
 * yanıtları yalnız ek `code` (+ `lockReason`) alanı kazandı (aşağıda sabit).
 */
async function read(error: unknown) {
  const res = bakimxWriteGuardResponse(error)
  return { status: res.status, body: await res.json() }
}

describe("bakimxWriteGuardResponse", () => {
  it("özellik kilidi: 403 + code + feature", async () => {
    const err = new PlanFeatureLockedError("procurement")
    expect(await read(err)).toEqual({
      status: 403,
      body: { error: err.message, code: "feature_locked", feature: "procurement" },
    })
  })

  it("kapalı şube: 403 + branch_closed", async () => {
    expect(await read(new BranchClosedError())).toEqual({
      status: 403,
      body: { error: BRANCH_CLOSED_WRITE_MESSAGE, code: "branch_closed" },
    })
  })

  it("rol reddi: 403 + mesaj", async () => {
    expect(await read(new PermissionError("parts.purchase"))).toEqual({
      status: 403,
      body: { error: "Bu işlem için yetkiniz yok." },
    })
  })

  it("beklenmeyen hata: 403 + hata mesajı (reddet varsayılanı)", async () => {
    expect(await read(new Error("boom"))).toEqual({ status: 403, body: { error: "boom" } })
  })

  it("Error olmayan ya da mesajsız hata: 403 + varsayılan mesaj", async () => {
    const expected = { status: 403, body: { error: "Bu işlem için yetkiniz yok." } }
    expect(await read("x")).toEqual(expected)
    expect(await read(new Error(""))).toEqual(expected)
  })
})

describe("bakimxWriteGuardResponse — paylaşılan eşlemeyle eklenen alanlar", () => {
  it("plan kilidi: 403, `error` aynı; `code`/`lockReason` ek", async () => {
    const { PlanWriteLockedError } = await import("@/lib/plan")
    const err = new PlanWriteLockedError("Plan süresi doldu.", "expired")
    const { status, body } = await read(err)
    expect(status).toBe(403)
    expect(body).toEqual({ error: "Plan süresi doldu.", code: "plan_locked", lockReason: "expired" })
  })

  it("geçici şifre ve iç hesap: 403 + code", async () => {
    const pw = new PasswordChangeRequiredError()
    expect(await read(pw)).toEqual({ status: 403, body: { error: pw.message, code: "password_change_required" } })
    const internal = new InternalWorkshopAccessError()
    expect(await read(internal)).toEqual({ status: 403, body: { error: internal.message, code: "internal_account" } })
  })
})
