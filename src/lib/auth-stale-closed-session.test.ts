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
let membershipActive = false
let membershipQueries = 0
let saves = 0
let failSave = false
let liveSession: Record<string, unknown> = {}

mock.module("@/lib/session", () => ({
  getSession: async () => {
    liveSession = {
      userId: "user-1",
      workshopId: sessionWorkshopId,
      authenticatedAt: 123,
      authMethod: "google_sso",
      surface: "tenant",
      save: async () => {
        if (failSave) throw new Error("Cookies can only be modified in a Server Action or Route Handler")
        saves++
      },
    }
    return liveSession
  },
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
      findFirst: async () => {
        membershipQueries++
        if (membershipClosed) {
          return { role: "owner", isActive: false, workshop: { kind: "customer", closedAt: new Date() } }
        }
        if (membershipActive) {
          return { role: "technician", isActive: true, workshop: { kind: "customer", closedAt: null } }
        }
        return null
      },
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

test("kapanış dışı bayat çerez ev atölyesine tek sorguyla düşer, çerez yerinde eşitlenir (#1229)", async () => {
  membershipClosed = false
  membershipActive = false
  userActive = true
  homeClosedAt = null
  sessionWorkshopId = "removed-branch"
  membershipQueries = 0
  saves = 0
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("home")
  expect(user?.staleClosedSession).toBeUndefined()
  expect(membershipQueries).toBe(1)
  expect(saves).toBe(1)
  expect(liveSession).toMatchObject({
    workshopId: "home",
    role: "owner",
    authenticatedAt: 123,
    authMethod: "google_sso",
    surface: "tenant",
  })
})

test("çerez yazılamayan kapsamda (Server Component) eşitleme atlanır, kimlik yine ev atölyesi (#1229)", async () => {
  failSave = true
  sessionWorkshopId = "removed-branch"
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  failSave = false
  expect(user?.workshopId).toBe("home")
})

test("etkin üyelikli şube çerezi eşitlenmez, şube kimliği korunur (#1229)", async () => {
  membershipActive = true
  sessionWorkshopId = "branch-2"
  saves = 0
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("branch-2")
  expect(user?.role).toBe("technician")
  expect(saves).toBe(0)
})
