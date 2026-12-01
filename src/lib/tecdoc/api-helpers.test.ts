import { describe, expect, mock, test } from "bun:test"
import { UnauthenticatedError } from "@/lib/auth-errors"

let authError: Error | null = new UnauthenticatedError()

mock.module("@/lib/auth", () => ({
  getCurrentUserWithWorkshop: async () => {
    if (authError) throw authError
    throw new Error("unexpected")
  },
}))

const { tecdocRouteGuard } = await import("./api-helpers")

describe("tecdocRouteGuard auth failures (#1224)", () => {
  test("unauthenticated -> 401 response instead of a thrown error", async () => {
    authError = new UnauthenticatedError()
    const res = await tecdocRouteGuard()
    expect((res as Response).status).toBe(401)
    expect(await (res as Response).json()).toEqual({ error: "Unauthorized", code: "unauthenticated" })
  })

  test("unknown error is still thrown", async () => {
    authError = null
    await expect(tecdocRouteGuard()).rejects.toThrow("unexpected")
  })
})
