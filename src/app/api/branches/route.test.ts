import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"

const OWNER = { id: "u1", workshopId: "w1", role: "owner", impersonatorAdminId: undefined }
const requireWritableFeatureWorkshop = mock(() =>
  Promise.resolve({ user: OWNER as unknown, workshop: { id: "w1" } }),
)
mock.module("server-only", () => ({}))
await installTransparentMock(mock, "@/lib/auth", {
  requireAuth: mock(() => Promise.resolve(null)),
  requireWritableFeatureWorkshop,
  getCurrentUserWithWorkshop: mock(() => Promise.resolve(null)),
}, { beforeEach, afterAll })
await installTransparentMock(mock, "@/lib/membership", {
  findActiveMembership: mock(() => Promise.resolve(null)),
  ensureMembership: mock(() => Promise.resolve()),
  activateWorkshopForUser: mock(() => Promise.resolve()),
}, { beforeEach, afterAll })
mock.module("@/lib/db", () => ({
  prisma: {
    workshop: {
      findUnique: mock(() =>
        Promise.resolve({ id: "w1", name: "Ana", settings: null, email: "a@b.c" }),
      ),
    },
    $transaction: mock(() => Promise.resolve({ id: "w2", name: "Şube 2", loginCode: "sube-2" })),
  },
}))

const save = mock(() => Promise.resolve())
let sessionData: Record<string, unknown> = {}
const getSession = mock(() => {
  const session = sessionData
  return Promise.resolve(Object.assign(session, { save }))
})
const establishSession = mock(() => Promise.resolve())
// Şeffaf olmalı (#1288): ham `mock.module` sahte session'ı gerçek `@/lib/auth`a sızdırıp
// sonra koşan auth testlerini düşürür; `@/lib/session`ın kendi testi olmadığından
// test-mock-isolation bunu YAKALAMAZ.
await installTransparentMock(mock, "@/lib/session", { establishSession, getSession }, { beforeEach, afterAll })

const { POST } = await import("./route")

const body = {
  name: "Şube 2",
  phone: "05320000000",
  city: "İstanbul",
  address: "Test mah. 1",
  sector: "auto_service",
  businessFeatures: [],
  teamSize: "solo",
  selectedModules: ["work_orders"],
  setupPreference: "self_service",
}

describe("POST /api/branches", () => {
  beforeEach(() => {
    save.mockClear()
    establishSession.mockClear()
  })

  test("şube oluşturma oturumu yerinde günceller: damgalar korunur (#1264)", async () => {
    sessionData = {
      userId: "u1",
      workshopId: "w1",
      role: "owner",
      authenticatedAt: 1_700_000_000_000,
      authMethod: "google_sso",
      surface: "admin",
    }
    const res = await POST(
      new Request("http://localhost/api/branches", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    )
    expect(res.status).toBe(201)
    expect(establishSession).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledTimes(1)
    expect(sessionData).toMatchObject({
      userId: "u1",
      workshopId: "w2",
      role: "owner",
      authenticatedAt: 1_700_000_000_000,
      authMethod: "google_sso",
      surface: "admin",
    })
  })
})
