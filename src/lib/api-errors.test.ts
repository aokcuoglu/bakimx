import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { apiErrorResponse, gateErrorResponse } from "@/lib/api-errors"
import { InternalWorkshopAccessError, PasswordChangeRequiredError } from "@/lib/auth-errors"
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

describe("gateErrorResponse", () => {
  test("gate errors map exactly like apiErrorResponse", async () => {
    const errors = [
      new PermissionError("settings.manage"),
      new PlanWriteLockedError("Kilitli", "trial_expired"),
      new PasswordChangeRequiredError(),
      new SeatLimitError("starter", 1, 1),
    ]
    for (const err of errors) {
      const gate = gateErrorResponse(err)
      expect(gate).not.toBeNull()
      expect({ status: gate!.status, body: await gate!.json() }).toEqual(await read(err))
    }
  })

  test("non-gate error -> null", () => {
    expect(gateErrorResponse(new Error("boom"))).toBeNull()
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
  ]

  test("routes do not hand-map gate errors", () => {
    for (const file of files) {
      const src = readFileSync(file, "utf8")
      expect(src.includes('"plan_locked"')).toBe(false)
      const pattern = /instanceof\s+(PlanWriteLockedError|PasswordChangeRequiredError)/
      expect(pattern.test(src)).toBe(false)
    }
  })

  test("api-errors.ts never imports @/lib/auth", () => {
    const src = readFileSync(join(root, "lib", "api-errors.ts"), "utf8")
    expect(src.includes('from "@/lib/auth"')).toBe(false)
  })
})
