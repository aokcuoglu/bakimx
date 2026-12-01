import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { AccountDeactivatedError, UnauthenticatedError } from "@/lib/auth-errors"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"

let authError: Error | null

await installTransparentMock(mock, "@/lib/auth", {
  requireBranchAuth: async () => {
    if (authError) throw authError
    return { workshopId: "w1" }
  },
}, { beforeEach, afterAll })
mock.module("@/lib/db", () => ({
  prisma: { vehicleBrand: { findMany: async () => [{ id: 1, name: "Audi" }] } },
}))

const { GET } = await import("./route")

beforeEach(() => {
  authError = null
})

describe("GET /api/vehicle-catalog/brands", () => {
  test("unauthenticated -> 401, not an unhandled 500 (#1224)", async () => {
    authError = new UnauthenticatedError()
    const res = await GET()
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe("unauthenticated")
  })

  test("deactivated seat -> 403", async () => {
    authError = new AccountDeactivatedError()
    expect((await GET()).status).toBe(403)
  })

  test("stale closed-branch session -> 403 branch_closed (#1282)", async () => {
    authError = new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE)
    const res = await GET()
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: BRANCH_CLOSED_SESSION_MESSAGE, code: "branch_closed" })
  })

  test("authenticated -> brands", async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ brands: [{ id: 1, name: "Audi" }] })
  })
})
