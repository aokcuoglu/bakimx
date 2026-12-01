import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { UserInactiveError } from "@/lib/user-inactive"

let user: Record<string, unknown> | null = null
let workshop: Record<string, unknown> | null = null

await installTransparentMock(mock, "@/lib/auth", { getCurrentUser: async () => user }, { beforeEach, afterAll })
mock.module("@/lib/db", () => ({ prisma: { workshop: { findUnique: async () => workshop } } }))
const { getAppData } = await import("./data")

beforeEach(() => {
  user = { id: "u1", workshopId: "home", isActive: true }
  workshop = { id: "home", closedAt: null }
})

test("açık şubede kullanıcı ve atölye döner", async () => {
  expect((await getAppData()).workshop).toEqual({ id: "home", closedAt: null })
})

test("bayat kapalı şube çerezi BranchClosedError fırlatır (#1210)", async () => {
  user = { ...user, staleClosedSession: true }
  await expect(getAppData()).rejects.toBeInstanceOf(BranchClosedError)
})

test("kapalı şube: etkin kullanıcıda da pasifte de BranchClosedError, yönlendirme yok", async () => {
  workshop = { id: "home", closedAt: new Date() }
  await expect(getAppData()).rejects.toBeInstanceOf(BranchClosedError)
  user = { ...user, isActive: false }
  await expect(getAppData()).rejects.toBeInstanceOf(BranchClosedError)
})

test("açık şubede pasif taklit edilen kullanıcı UserInactiveError fırlatır, yönlendirmez (#1230)", async () => {
  user = { ...user, isActive: false, impersonatorAdminId: "admin1" }
  await expect(getAppData()).rejects.toBeInstanceOf(UserInactiveError)
})

test("açık şubede pasif hesap session_inactive'e yönlenir; kullanıcı yoksa session_invalid", async () => {
  user = { ...user, isActive: false }
  await expect(getAppData()).rejects.toMatchObject({ digest: expect.stringContaining("/login?reason=session_inactive") })
  user = null
  await expect(getAppData()).rejects.toMatchObject({ digest: expect.stringContaining("/login?reason=session_invalid") })
})
