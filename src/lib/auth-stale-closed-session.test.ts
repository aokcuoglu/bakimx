/**
 * #1210 — kapatma sonrası bayat sekme: çerez kapatılmış şubeyi gösterir, kimlik
 * ev atölyesine düşer. Yazma kapıları o ev atölyesine SESSİZCE yazmamalı.
 */
import { expect, mock, test } from "bun:test"
import { BranchClosedError } from "@/lib/branches/branch-open"

let sessionWorkshopId = "closed-branch"
let membershipClosed = true
let userActive = true
let homeClosedAt: Date | null = null

mock.module("@/lib/session", () => ({
  getSession: async () => ({ userId: "user-1", workshopId: sessionWorkshopId }),
  getImpersonationOverlay: async () => null,
}))
mock.module("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: async () => ({
        id: "user-1",
        email: "a@b.c",
        username: null,
        workshopId: "home",
        firstName: null,
        lastName: null,
        role: "owner",
        isActive: userActive,
        mustChangePassword: false,
        dashboardTourCompletedAt: null,
        technicianId: null,
        workshop: { kind: "customer", closedAt: homeClosedAt },
        team: null,
      }),
    },
    workshopMembership: {
      findFirst: async ({ where }: { where: { workshop: { closedAt: unknown } } }) =>
        // Açık-şube aramasında (closedAt: null) üyelik yok; kapalı aramasında var.
        where.workshop.closedAt === null ? null : membershipClosed ? { id: "m1" } : null,
    },
    workshop: { findUnique: async () => ({ id: "home", closedAt: null, planTier: "pro" }) },
  },
}))

test("çerez kapalı şubeyi gösteriyorsa kimlik işaretlenir (layout toparlayabilsin)", async () => {
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("home")
  expect(user?.staleClosedSession).toBe(true)
})

test("işaretli kimlikle yazma/okuma kapısı BranchClosedError fırlatır", async () => {
  const { requireWritableWorkshop, getCurrentUserWithWorkshop } = await import("./auth")
  await expect(getCurrentUserWithWorkshop()).rejects.toBeInstanceOf(BranchClosedError)
  await expect(requireWritableWorkshop("orders.manage" as never)).rejects.toBeInstanceOf(BranchClosedError)
})

test("çerez kapalı bir şubeyi göstermiyorsa işaret yoktur", async () => {
  membershipClosed = false
  sessionWorkshopId = "unrelated"
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.staleClosedSession).toBeUndefined()
})

test("pasif kullanıcı + kapalı ev atölyesi: BranchClosedError; açık ev atölyesi: mevcut ileti (#1210)", async () => {
  membershipClosed = false
  sessionWorkshopId = "home"
  userActive = false
  const { requireAuth } = await import("./auth")

  homeClosedAt = new Date()
  await expect(requireAuth()).rejects.toBeInstanceOf(BranchClosedError)

  homeClosedAt = null
  await expect(requireAuth()).rejects.toThrow("Hesabınız devre dışı bırakılmıştır.")
  await expect(requireAuth()).rejects.not.toBeInstanceOf(BranchClosedError)
})
