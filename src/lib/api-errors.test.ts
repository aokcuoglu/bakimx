import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { apiErrorResponse } from "@/lib/api-errors"
import { InternalWorkshopAccessError, PasswordChangeRequiredError } from "@/lib/auth-errors"
import { assertWritableOr403 } from "@/lib/plan-guard"
import { PlanWriteLockedError } from "@/lib/plan"
import { PermissionError, SeatLimitError } from "@/lib/rbac"
import { WorkshopQuotaExceededError } from "@/lib/rapidapi-quota"

async function read(err: unknown) {
  const res = apiErrorResponse(err)
  return { status: res.status, body: await res.json() }
}

describe("apiErrorResponse", () => {
  test("PlanWriteLockedError -> 403 with code and lockReason", async () => {
    for (const reason of ["trial_expired", "pending"] as const) {
      const err = new PlanWriteLockedError("Kilitli", reason)
      expect(await read(err)).toEqual({
        status: 403,
        body: { error: "Kilitli", code: "plan_locked", lockReason: reason },
      })
    }
  })

  test("PermissionError -> 403", async () => {
    const out = await read(new PermissionError("settings.manage"))
    expect(out.status).toBe(403)
    expect(out.body.error).toBe("Bu işlem için yetkiniz yok.")
  })

  test("password change and internal account -> 403 with code", async () => {
    const pw = await read(new PasswordChangeRequiredError())
    expect(pw.status).toBe(403)
    expect(pw.body.code).toBe("password_change_required")
    expect(typeof pw.body.error).toBe("string")
    const internal = await read(new InternalWorkshopAccessError())
    expect(internal.status).toBe(403)
    expect(internal.body.code).toBe("internal_account")
  })

  test("SeatLimitError -> 409", async () => {
    const out = await read(new SeatLimitError("starter", 1, 1))
    expect(out.status).toBe(409)
    expect(out.body.code).toBe("seat_limit")
  })

  test("WorkshopQuotaExceededError -> 429", async () => {
    const out = await read(new WorkshopQuotaExceededError(10))
    expect(out.status).toBe(429)
    expect(out.body.code).toBe("quota_exceeded")
  })

  test("unknown error -> generic 500 without leaking the message", async () => {
    const out = await read(new Error("secret internals"))
    expect(out).toEqual({ status: 500, body: { error: "Bir hata oluştu" } })
  })
})

describe("assertWritableOr403 parity", () => {
  const base = {
    planTier: "starter",
    subscriptionStatus: "trialing",
    approvalStatus: "approved",
    trialEndsAt: new Date(Date.now() - 86_400_000),
    currentPeriodEnd: null,
  } as const

  test("locked workshop returns the same body as apiErrorResponse", async () => {
    const locked = assertWritableOr403(base)
    expect(locked).not.toBeNull()
    expect(locked!.status).toBe(403)
    const body = await locked!.json()
    expect(body.code).toBe("plan_locked")
    expect(body.lockReason).toBe("trial_expired")
    expect(body).toEqual(
      (await read(new PlanWriteLockedError(body.error, "trial_expired"))).body
    )
  })

  test("writable workshop returns null", () => {
    expect(
      assertWritableOr403({
        ...base,
        subscriptionStatus: "active",
        trialEndsAt: null,
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      })
    ).toBeNull()
  })
})

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

describe("single mapping source (source scan)", () => {
  const root = join(import.meta.dir, "..")
  const files = [
    ...walk(join(root, "app", "api")).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
    join(root, "lib", "plan-guard.ts"),
  ]

  test("routes and plan-guard do not hand-map gate errors", () => {
    for (const file of files) {
      const src = readFileSync(file, "utf8")
      expect(src.includes('"plan_locked"')).toBe(false)
      // plan-guard.ts yakalamak için PlanWriteLockedError'a instanceof yapmak zorunda; yanıtı yine tek yardımcıdan üretir.
      const pattern = file.endsWith("plan-guard.ts")
        ? /instanceof\s+PasswordChangeRequiredError/
        : /instanceof\s+(PlanWriteLockedError|PasswordChangeRequiredError)/
      expect(pattern.test(src)).toBe(false)
    }
  })

  test("api-errors.ts never imports @/lib/auth", () => {
    const src = readFileSync(join(root, "lib", "api-errors.ts"), "utf8")
    expect(src.includes('from "@/lib/auth"')).toBe(false)
  })
})
