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
let dbRole = "owner"
let homeKind = "customer"
let homeTechnicianId: string | null = null
let requestHeaders: Headers | null = null
let homeTeam: { workshopId: string; permissions: string[] } | null = null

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
await installTransparentMock(
  mock,
  "next/headers",
  {
    headers: async () => {
      if (!requestHeaders) throw new Error("headers was called outside a request scope")
      return requestHeaders
    },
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
        role: dbRole,
        isActive: userActive,
        mustChangePassword: false,
        dashboardTourCompletedAt: null,
        technicianId: homeTechnicianId,
        workshop: { kind: homeKind, closedAt: homeClosedAt },
        team: homeTeam,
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
  sessionRole = "owner"
  saves = 0
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  sessionRole = undefined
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
  dbRole = "owner"
  homeKind = "customer"
  requestHeaders = null
  homeTeam = null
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

// ---- #1490: sayfa render yolundaki teknisyen kapısı + rol eşitleme ----

const PATH = "x-bakimx-pathname"

async function redirectTargetOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? ""
    if (!digest.startsWith("NEXT_REDIRECT")) throw error
    return digest.split(";")[2] ?? null
  }
}

test("rolü düşürülmüş kullanıcı layout'suz (yumuşak gezinme) render'da da ofis yolundan atılır (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = "manager" // bayat çerez
  dbRole = "usta"
  requestHeaders = new Headers({ [PATH]: "/customers" })
  const { getCurrentUser } = await import("./auth")
  expect(await redirectTargetOf(getCurrentUser())).toBe("/technician")
})

test("kapı: yükseltilmiş kullanıcı, teknisyen yolu, başlıksız istek ve istek dışı geçer (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  const { getCurrentUser } = await import("./auth")

  dbRole = "manager"
  sessionRole = "usta"
  requestHeaders = new Headers({ [PATH]: "/customers" })
  expect(await redirectTargetOf(getCurrentUser())).toBeNull()

  dbRole = "usta"
  requestHeaders = new Headers({ [PATH]: "/technician/orders/1" })
  expect(await redirectTargetOf(getCurrentUser())).toBeNull()

  requestHeaders = new Headers() // route handler: yol başlığı yok
  expect(await redirectTargetOf(getCurrentUser())).toBeNull()

  requestHeaders = null // istek kapsamı dışı
  expect(await redirectTargetOf(getCurrentUser())).toBeNull()
})

test("kapı: iç atölye (satış danışmanı staff) ve /admin/* yöneticisi kilitlenmez (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  dbRole = "staff"
  const { getCurrentUser } = await import("./auth")

  homeKind = "internal"
  requestHeaders = new Headers({ [PATH]: "/admin/sales" })
  expect(await redirectTargetOf(getCurrentUser())).toBeNull()

  homeKind = "customer" // SSO yöneticisi müşteri atölyesine bağlı staff olsa bile
  requestHeaders = new Headers({ [PATH]: "/admin/users" })
  expect(await redirectTargetOf(getCurrentUser())).toBeNull()
})

test("ev atölyesi yolunda bayat çerez rolü eşitlenir, şube kimliği korunur (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = "usta"
  dbRole = "manager"
  const { getCurrentUser } = await import("./auth")
  await getCurrentUser()
  expect(saves).toBe(1)
  expect(liveSession).toMatchObject({ workshopId: "home", role: "manager" })
})

test("rolsüz Google SSO oturumuna rol yazılmaz (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = undefined
  dbRole = "staff"
  const { getCurrentUser } = await import("./auth")
  await getCurrentUser()
  expect(saves).toBe(0)
  expect(liveSession.role).toBeUndefined()
  expect(liveSession.authMethod).toBe("google_sso")
})

test("çerez yazılamayan kapsamda rol eşitlemesi atlanır, kimlik yine çözülür (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = "usta"
  dbRole = "manager"
  failSave = true
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  failSave = false
  expect(user?.role).toBe("manager")
  expect(saves).toBe(0)
})

test("istemcinin gönderdiği next-action başlığı ofis yolunu muaf TUTMAZ (#1490)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = "manager"
  dbRole = "usta"
  requestHeaders = new Headers({ [PATH]: "/customers", "next-action": "x", RSC: "1" })
  const { getCurrentUser } = await import("./auth")
  expect(await redirectTargetOf(getCurrentUser())).toBe("/technician")
})

test("şube oturumu ev atölyesinin teknisyen bağını taşımaz, ev oturumu korur (#1500)", async () => {
  resetStale()
  homeTechnicianId = "tech-home"
  membershipActive = true
  sessionWorkshopId = "branch-2"
  const { getCurrentUser } = await import("./auth")
  try {
    const branch = await getCurrentUser()
    expect(branch?.workshopId).toBe("branch-2")
    expect(branch?.technicianId).toBeNull()

    resetStale()
    sessionWorkshopId = "home"
    const home = await getCurrentUser()
    expect(home?.workshopId).toBe("home")
    expect(home?.technicianId).toBe("tech-home")
  } finally {
    homeTechnicianId = null
  }
})

// ---- #1497: /api teknisyen kapısı (veritabanı rolü) ----

const API_PATH = "x-bakimx-api-pathname"

test("api: DB'de usta, çerezde manager: ofis API'sinde TechnicianApiForbiddenError, teknisyen ucu geçer (#1497)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = "manager"
  dbRole = "usta"
  const { requireBranchAuth, TechnicianApiForbiddenError } = await import("./auth")

  for (const apiPath of ["/api/cashbox/export", "/api/settings/branding", "/api/branches"]) {
    requestHeaders = new Headers({ [API_PATH]: apiPath })
    await expect(requireBranchAuth()).rejects.toBeInstanceOf(TechnicianApiForbiddenError)
  }
  for (const apiPath of ["/api/technician/notifications", "/api/customers", "/api/orders/items"]) {
    requestHeaders = new Headers({ [API_PATH]: apiPath })
    expect((await requireBranchAuth()).role).toBe("usta")
  }
})

test("api: çerezde usta, DB'de manager: ofis API'sine girer ve çerez eşitlenir (#1497)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  sessionRole = "usta"
  dbRole = "manager"
  requestHeaders = new Headers({ [API_PATH]: "/api/cashbox/export" })
  const { requireBranchAuth } = await import("./auth")
  expect((await requireBranchAuth()).role).toBe("manager")
  expect(saves).toBe(1)
})

test("api: getCurrentUser fırlatmaz; iç atölye muaf; başlıksız istek karar vermez (#1497)", async () => {
  resetStale()
  sessionWorkshopId = "home"
  dbRole = "usta"
  const { getCurrentUser, requireBranchAuth } = await import("./auth")

  requestHeaders = new Headers({ [API_PATH]: "/api/cashbox/export" })
  expect((await getCurrentUser())?.role).toBe("usta")

  homeKind = "internal"
  expect((await getCurrentUser())?.role).toBe("usta")
  homeKind = "customer"

  requestHeaders = new Headers()
  expect((await requireBranchAuth()).role).toBe("usta")
})

// ---- #1499: ev ekibi şube oturumunda yalnız kısıtlar ----

const branchMembership = (role: string) => ({
  role,
  isActive: true,
  workshop: { kind: "customer", closedAt: null },
})

test("şube oturumu (çerez ≠ ayna): ev ekibi izinleri rol matrisiyle kesişir (#1499)", async () => {
  resetStale()
  const { ROLE_PERMISSIONS } = await import("./roles")
  const restricted = ROLE_PERMISSIONS.manager.filter((p) => p !== "cashbox.manage")
  homeTeam = { workshopId: "home", permissions: [...restricted, "bilinmeyen.izin"] }
  membershipOverride = branchMembership("manager")
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.workshopId).toBe("branch-x")
  expect(user?.role).toBe("manager")
  expect(user?.teamPermissions).toEqual(restricted)
  expect(user?.teamPermissions).not.toContain("cashbox.manage")
})

test("şube oturumu: ev ekibi rol matrisini genişletemez (çırak team/cashbox alamaz) (#1499)", async () => {
  resetStale()
  const { ROLE_PERMISSIONS } = await import("./roles")
  homeTeam = { workshopId: "home", permissions: [...ROLE_PERMISSIONS.manager] }
  membershipOverride = branchMembership("cirak")
  const { getCurrentUser } = await import("./auth")
  const user = await getCurrentUser()
  expect(user?.teamPermissions).toEqual([...ROLE_PERMISSIONS.cirak].filter((p) => ROLE_PERMISSIONS.manager.includes(p)))
  expect(user?.teamPermissions).not.toContain("team.manage")
  expect(user?.teamPermissions).not.toContain("cashbox.manage")
})

test("şube oturumu: sahip için ekip izni null, ekipsiz kullanıcı null (#1499)", async () => {
  resetStale()
  homeTeam = { workshopId: "home", permissions: [] }
  membershipOverride = branchMembership("owner")
  const { getCurrentUser } = await import("./auth")
  expect((await getCurrentUser())?.teamPermissions).toBeNull()

  homeTeam = null
  membershipOverride = branchMembership("manager")
  expect((await getCurrentUser())?.teamPermissions).toBeNull()
})

test("ana yol: ekip başka atölyeye aitse (geçiş sonrası) yalnız kısıtlar; aynı atölyede olduğu gibi (#1499)", async () => {
  resetStale()
  const { ROLE_PERMISSIONS } = await import("./roles")
  const { getCurrentUser } = await import("./auth")
  sessionWorkshopId = "home"
  dbRole = "manager"

  homeTeam = { workshopId: "other-ws", permissions: ["team.manage", "order.edit"] }
  expect((await getCurrentUser())?.teamPermissions).toEqual(["team.manage", "order.edit"])

  homeTeam = { workshopId: "other-ws", permissions: ["team.manage", "billing.manage", "order.reopen", "catalog.manage"] }
  expect((await getCurrentUser())?.teamPermissions).toEqual(["team.manage", "catalog.manage"])

  dbRole = "cirak"
  homeTeam = { workshopId: "other-ws", permissions: [...ROLE_PERMISSIONS.manager] }
  expect((await getCurrentUser())?.teamPermissions).not.toContain("team.manage")

  dbRole = "manager"
  homeTeam = { workshopId: "home", permissions: ["records.manage", "billing.manage"] }
  expect((await getCurrentUser())?.teamPermissions).toEqual(["records.manage", "billing.manage"])
})
