/**
 * #1210 — kapatma sonrası bayat sekme: çerez kapatılmış şubeyi gösterir, kimlik
 * ev atölyesine düşer. Yazma kapıları o ev atölyesine SESSİZCE yazmamalı.
 */
import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"

let sessionWorkshopId = "closed-branch"
let membershipClosed = true
let userActive = true
let homeClosedAt: Date | null = null
let membershipActive = false
let membershipOverride: { role: string; isActive: boolean; workshop: { kind: string; closedAt: Date | null } } | null | undefined
let saveError: Error | null = null
let membershipQueries = 0
let saves = 0
let failSave = false
let liveSession: Record<string, unknown> = {}
let sessionRole: string | undefined

await installTransparentMock(
  mock,
  "@/lib/session",
  {
    getSession: async () => {
      liveSession = {
        userId: "user-1",
        workshopId: sessionWorkshopId,
        ...(sessionRole ? { role: sessionRole } : {}),
        authenticatedAt: 123,
        authMethod: "google_sso",
        surface: "tenant",
        save: async () => {
          if (saveError) throw saveError
          if (failSave) throw new Error("Cookies can only be modified in a Server Action or Route Handler")
          saves++
        },
      }
      return liveSession
    },
    getImpersonationOverlay: async () => null,
  },
  { beforeEach, afterAll },
)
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
        if (membershipOverride !== undefined) return membershipOverride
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

test("etkin üyelikli şube çerezinde şube kimliği korunur, yalnız bayat rol eşitlenir (#1229, #1490)", async () => {
  membershipActive = true
  sessionWorkshopId = "branch-2"
  saves = 0
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("branch-2")
  expect(user?.role).toBe("technician")
  // Çerezdeki rol ("owner") üyelik rolünden ("technician") farklı: yalnız rol eşitlenir.
  expect(saves).toBe(1)
  expect(liveSession).toMatchObject({ workshopId: "branch-2", role: "technician" })
})

test("çerez rolü zaten çözülen rolle aynıysa çerez yazılmaz (#1490)", async () => {
  membershipActive = true
  sessionWorkshopId = "branch-2"
  sessionRole = "technician"
  saves = 0
  const { getCurrentUser } = await import("./auth")
  await getCurrentUser()
  sessionRole = undefined
  expect(saves).toBe(0)
})

function resetStale() {
  membershipClosed = false
  membershipActive = false
  membershipOverride = undefined
  userActive = true
  homeClosedAt = null
  sessionWorkshopId = "branch-x"
  membershipQueries = 0
  saves = 0
  failSave = false
  saveError = null
  sessionRole = undefined
}

test("etkin üyelik ama KAPALI şube: ev atölyesi + staleClosedSession, çerez yazılmaz (#1229)", async () => {
  resetStale()
  membershipOverride = { role: "owner", isActive: true, workshop: { kind: "customer", closedAt: new Date() } }
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("home")
  expect(user?.staleClosedSession).toBe(true)
  expect(saves).toBe(0)
})

test("etkin üyelik ama şube türü customer değil: ev atölyesi, tek eşitleme (#1229)", async () => {
  resetStale()
  membershipOverride = { role: "owner", isActive: true, workshop: { kind: "internal", closedAt: null } }
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("home")
  expect(user?.staleClosedSession).toBeUndefined()
  expect(saves).toBe(1)
})

test("PASİF üyelik, açık şube: ev atölyesi, tam bir eşitleme; sonra ek sorgu yok (#1229)", async () => {
  resetStale()
  membershipOverride = { role: "owner", isActive: false, workshop: { kind: "customer", closedAt: null } }
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("home")
  expect(saves).toBe(1)
  expect(membershipQueries).toBe(1)

  // Eşitlenmiş çerez ev atölyesini gösterir: üyelik sorgusu hiç çalışmaz.
  sessionWorkshopId = "home"
  membershipQueries = 0
  const again = await getCurrentUser()
  expect(again?.workshopId).toBe("home")
  expect(membershipQueries).toBe(0)
})

test("salt-okunur çerez hatası sessiz; başka hata loglanır ama fırlatılmaz (#1229)", async () => {
  const { getCurrentUser } = await import("./auth")
  const original = console.error
  const logged: unknown[][] = []
  console.error = (...args: unknown[]) => void logged.push(args)
  try {
    resetStale()
    saveError = Object.assign(new Error("x"), { name: "ReadonlyRequestCookiesError" })
    expect((await getCurrentUser())?.workshopId).toBe("home")
    expect(logged).toHaveLength(0)

    resetStale()
    saveError = new Error("disk full")
    expect((await getCurrentUser())?.workshopId).toBe("home")
    expect(logged).toHaveLength(1)
  } finally {
    console.error = original
  }
})

test("requireBranchAuth bayat kapalı-şube oturumunda fırlatır; çıplak requireAuth fırlatmaz (#1228)", async () => {
  resetStale()
  membershipOverride = { role: "owner", isActive: false, workshop: { kind: "customer", closedAt: new Date() } }
  const { requireAuth, requireBranchAuth } = await import("./auth")
  await expect(requireBranchAuth()).rejects.toBeInstanceOf(BranchClosedError)
  // Ev atölyesine düşen kimlik: okuma action'ları bu yüzden requireBranchAuth'a geçti.
  const fallback = await requireAuth()
  expect(fallback.workshopId).toBe("home")
  expect(fallback.staleClosedSession).toBe(true)
})

test("requireBranchAuth geçerli şube oturumunda kullanıcıyı döndürür (#1228)", async () => {
  resetStale()
  membershipActive = true
  sessionWorkshopId = "branch-2"
  const { requireBranchAuth } = await import("./auth")
  const user = await requireBranchAuth()
  expect(user.workshopId).toBe("branch-2")
  expect(user.staleClosedSession).toBeUndefined()

  resetStale()
  sessionWorkshopId = "home"
  expect((await requireBranchAuth()).workshopId).toBe("home")
})

test("bayat oturum kapıları yenileme iletisini ve branch_closed kodunu taşır (#1282)", async () => {
  resetStale()
  membershipOverride = { role: "owner", isActive: false, workshop: { kind: "customer", closedAt: new Date() } }
  const { requireBranchAuth, getCurrentUserWithWorkshop } = await import("./auth")
  for (const gate of [requireBranchAuth, getCurrentUserWithWorkshop]) {
    const err = await gate().then(
      () => null,
      (e: unknown) => e,
    )
    expect(err).toBeInstanceOf(BranchClosedError)
    expect((err as BranchClosedError).message).toBe(BRANCH_CLOSED_SESSION_MESSAGE)
    expect((err as BranchClosedError).code).toBe("branch_closed")
  }
})
