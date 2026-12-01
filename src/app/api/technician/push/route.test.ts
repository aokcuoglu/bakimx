import { beforeEach, describe, expect, mock, test } from "bun:test"
import type { AuthUser } from "@/lib/auth"

let currentUser: Partial<AuthUser> = {}
const upsert = mock(async () => ({}))
const deleteMany = mock(async () => ({ count: 1 }))

mock.module("@/lib/db", () => ({ prisma: { pushSubscription: { upsert, deleteMany } } }))
mock.module("@/lib/technician/feature-auth", () => ({
  requireAuth: async () => currentUser,
}))
mock.module("@/lib/push/config", () => ({
  getVapidConfig: () => ({ publicKey: "pub", privateKey: "priv", subject: "mailto:x@y.z" }),
}))

const { POST, DELETE } = await import("./route")

const sub = {
  endpoint: "https://push.example.com/abc",
  keys: { p256dh: "p256dh-key-value", auth: "auth-key-value" },
}

function req(method: string, body: unknown) {
  return new Request("http://localhost/api/technician/push", {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  })
}

beforeEach(() => {
  upsert.mockClear()
  deleteMany.mockClear()
  currentUser = { id: "u1", workshopId: "w1", mustChangePassword: false }
})

describe("/api/technician/push şifre kapısı (#1241)", () => {
  test("geçici şifreli kullanıcı POST -> 403 password_change_required, yazma yok", async () => {
    currentUser = { ...currentUser, mustChangePassword: true }
    const res = await POST(req("POST", sub))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe("password_change_required")
    expect(upsert).not.toHaveBeenCalled()
  })

  test("geçici şifreli kullanıcı DELETE -> 403, silme yok", async () => {
    currentUser = { ...currentUser, mustChangePassword: true }
    const res = await DELETE(req("DELETE", { endpoint: sub.endpoint }))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe("password_change_required")
    expect(deleteMany).not.toHaveBeenCalled()
  })

  test("kurucu impersonation'ı kapıdan muaftır", async () => {
    currentUser = { ...currentUser, mustChangePassword: true, impersonatorAdminId: "admin-1" }
    const res = await POST(req("POST", sub))
    expect(res.status).toBe(200)
  })

  test("normal kullanıcı POST/DELETE çalışır", async () => {
    const ok = await POST(req("POST", sub))
    expect(ok.status).toBe(200)
    expect(upsert).toHaveBeenCalledTimes(1)
    const del = await DELETE(req("DELETE", { endpoint: sub.endpoint }))
    expect(del.status).toBe(200)
    expect(deleteMany).toHaveBeenCalledTimes(1)
  })
})
