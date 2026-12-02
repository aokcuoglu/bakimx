import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"

const requireAuth = mock(() => Promise.resolve(null as unknown))
const findActiveMembership = mock(() => Promise.resolve(null as unknown))
const activateWorkshopForUser = mock(() => Promise.resolve())
const establishSession = mock(() => Promise.resolve())
const save = mock(() => Promise.resolve())
let sessionData: Record<string, unknown> = {}
const getSession = mock(() => Promise.resolve({ ...sessionData, save }))

await installTransparentMock(mock, "@/lib/auth", { requireAuth }, { beforeEach, afterAll })
await installTransparentMock(mock, "@/lib/membership", {
  findActiveMembership,
  activateWorkshopForUser,
}, { beforeEach, afterAll })
let closedAt: Date | null = null
mock.module("@/lib/db", () => ({
  prisma: {
    $transaction: async (fn: (tx: unknown) => unknown) => fn({ $queryRaw: async () => [{ closedAt }] }),
  },
}))
// Şeffaf olmalı (#1288): ham `mock.module` sahte session'ı gerçek `@/lib/auth`a sızdırıp
// sonra koşan auth testlerini düşürür. `@/lib/session`ın kendi testi olmadığından
// test-mock-isolation'ın ana kuralı bunu görmez; şeffaf kurulan belirteci başka bir
// dosyada ham sahtelemeyi ise ayrı kural yakalar (#1296).
await installTransparentMock(mock, "@/lib/session", { establishSession, getSession }, { beforeEach, afterAll })
const getBranchLapse = mock(() => Promise.resolve({ lapsedUnderActiveAccount: false, accountWorkshopId: null as string | null }))
const healBranchLapse = mock(() => Promise.resolve(false))
mock.module("@/lib/billing/branch-lapse-context", () => ({ getBranchLapse, healBranchLapse }))

const { POST } = await import("./route")

describe("POST /api/branches/switch", () => {
  beforeEach(() => {
    closedAt = null
    requireAuth.mockReset()
    findActiveMembership.mockReset()
    activateWorkshopForUser.mockReset()
    establishSession.mockReset()
    save.mockClear()
    sessionData = {}
    getBranchLapse.mockClear()
    healBranchLapse.mockReset()
    healBranchLapse.mockResolvedValue(false)
    getBranchLapse.mockResolvedValue({ lapsedUnderActiveAccount: false, accountWorkshopId: null })
  })

  test("rejects non-member workshop", async () => {
    requireAuth.mockResolvedValue({
      id: "u1",
      workshopId: "w1",
      role: "owner",
      impersonatorAdminId: undefined,
    })
    findActiveMembership.mockResolvedValue(null)

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(403)
    expect(activateWorkshopForUser).not.toHaveBeenCalled()
    expect(getBranchLapse).not.toHaveBeenCalled()
  })

  test("dönemi bitmiş şubeye (hesap aktif) geçişi 409 ile reddeder (#1096)", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    findActiveMembership.mockResolvedValue({
      role: "owner",
      workshop: { name: "Şube 2", kind: "customer", approvalStatus: "approved" },
    })
    getBranchLapse.mockResolvedValue({ lapsedUnderActiveAccount: true, accountWorkshopId: "w1" })

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(409)
    const body = (await res.json()) as { code: string }
    expect(body.code).toBe("branch_plan_lapsed")
    expect(getBranchLapse).toHaveBeenCalledWith("w2")
    expect(healBranchLapse).toHaveBeenCalledWith("w2", { actorUserId: "u1", source: "branch_switch" })
    expect(activateWorkshopForUser).not.toHaveBeenCalled()
    expect(establishSession).not.toHaveBeenCalled()
  })

  test("kaymış şube onarılırsa geçiş sürer (#1108)", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    findActiveMembership.mockResolvedValue({
      role: "owner",
      workshop: { name: "Şube 2", kind: "customer", approvalStatus: "approved" },
    })
    getBranchLapse.mockResolvedValue({ lapsedUnderActiveAccount: true, accountWorkshopId: "w1" })
    healBranchLapse.mockResolvedValue(true)

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(200)
    expect(establishSession).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledTimes(1)
  })

  test("kaymamış şubede onarım çağrılmaz", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    findActiveMembership.mockResolvedValue({
      role: "owner",
      workshop: { name: "Şube 2", kind: "customer", approvalStatus: "approved" },
    })
    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(200)
    expect(healBranchLapse).not.toHaveBeenCalled()
  })

  test("switches when membership exists", async () => {
    requireAuth.mockResolvedValue({
      id: "u1",
      workshopId: "w1",
      role: "owner",
      impersonatorAdminId: undefined,
    })
    findActiveMembership.mockResolvedValue({
      role: "owner",
      workshop: {
        name: "Şube 2",
        kind: "customer",
        approvalStatus: "approved",
      },
    })

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(200)
    expect(activateWorkshopForUser).toHaveBeenCalledWith({
      userId: "u1",
      workshopId: "w2",
      role: "owner",
      tx: expect.anything(),
    })
    expect(establishSession).not.toHaveBeenCalled()
  })

  test("farklı şubeye geçiş kimlik damgalarını korur, yalnız şube/rol değişir (#1229)", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    findActiveMembership.mockResolvedValue({
      role: "technician",
      workshop: { name: "Şube 2", kind: "customer", approvalStatus: "approved" },
    })
    const live: Record<string, unknown> = {
      userId: "u1",
      workshopId: "w1",
      role: "owner",
      authenticatedAt: 123,
      authMethod: "google_sso",
      surface: "tenant",
      save,
    }
    getSession.mockResolvedValueOnce(live as never)

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(200)
    expect(save).toHaveBeenCalledTimes(1)
    expect(live).toMatchObject({
      userId: "u1",
      workshopId: "w2",
      role: "technician",
      authenticatedAt: 123,
      authMethod: "google_sso",
      surface: "tenant",
    })
    expect(establishSession).not.toHaveBeenCalled()
  })

  test("kapalı şubeye geçiş 403 branch_closed döner, oturum kurulmaz (#1192)", async () => {
    closedAt = new Date()
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    findActiveMembership.mockResolvedValue({
      role: "owner",
      workshop: { name: "Şube 2", kind: "customer", approvalStatus: "approved" },
    })
    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe("branch_closed")
    expect(activateWorkshopForUser).not.toHaveBeenCalled()
    expect(establishSession).not.toHaveBeenCalled()
  })

  test("aynı şubeye istek bayat çerezi yerinde eşitler, damgayı korur (#1210)", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    const live: Record<string, unknown> = {
      userId: "u1",
      workshopId: "closed-w",
      authenticatedAt: 123,
      authMethod: "google_sso",
      surface: "tenant",
      save,
    }
    getSession.mockResolvedValueOnce(live as never)

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w1" }),
      }),
    )
    expect(res.status).toBe(200)
    expect(save).toHaveBeenCalledTimes(1)
    expect(live).toMatchObject({ workshopId: "w1", role: "owner", authenticatedAt: 123, authMethod: "google_sso", surface: "tenant" })
    expect(establishSession).not.toHaveBeenCalled()
    expect(activateWorkshopForUser).not.toHaveBeenCalled()
  })

  test("çerez zaten etkin şubedeyse hiçbir şey yazılmaz (#1210)", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined })
    sessionData = { userId: "u1", workshopId: "w1" }

    await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w1" }),
      }),
    )
    expect(save).not.toHaveBeenCalled()
  })

  test("taklit modunda aynı şube isteği de oturumu değiştirmez (#1210)", async () => {
    requireAuth.mockResolvedValue({ id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: "admin" })

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w1" }),
      }),
    )
    expect(res.status).toBe(403)
    expect(establishSession).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })

  test("blocks impersonation", async () => {
    requireAuth.mockResolvedValue({
      id: "u1",
      workshopId: "w1",
      role: "owner",
      impersonatorAdminId: "admin",
    })

    const res = await POST(
      new Request("http://localhost/api/branches/switch", {
        method: "POST",
        body: JSON.stringify({ workshopId: "w2" }),
      }),
    )
    expect(res.status).toBe(403)
  })
})
