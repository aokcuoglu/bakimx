import { describe, expect, it } from "bun:test"
import { BRANCH_CLOSED_WRITE_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"
import { PlanFeatureLockedError } from "@/lib/plan"
import { PermissionError } from "@/lib/rbac"
import { bakimxWriteGuardResponse } from "./bakimx-catalog-guard"

/**
 * #1242 — `bakimxWriteGuardResponse` yanıt gövdeleri SABİT. İstemci
 * (`createBakimxOrder`, bakimx-client.ts) yalnız `error`u okur; `code`/`feature`
 * ek alanlardır. Bu test eşlemeyi `gateErrorResponse` üzerine kurarken
 * gövdelerin değişmediğini kanıtlar.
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
})
