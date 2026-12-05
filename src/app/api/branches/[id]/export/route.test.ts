import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"

/**
 * #1201 — dışa aktarma route'unun kapı ve yanıt davranışı. `@/lib/auth` ve
 * `branch-export-db` (kendi testi var) ŞEFFAF sahtelenir; `@/lib/db` precedent
 * gibi ham (bkz. branches/switch/route.test.ts). `server-only` paket işaretçisi.
 */
mock.module("server-only", () => ({}))
const auditCreate = mock(() => Promise.resolve({}))
mock.module("@/lib/db", () => ({ prisma: { auditLog: { create: auditCreate } } }))

type Session = { user: { id: string; role: string; impersonatorAdminId?: string | null }; workshop: { id: string; organizationId: string | null } }
const requireWritableWorkshop = mock(() => Promise.resolve(null as unknown as Session))
const resolveBranchExportTarget = mock(() => Promise.resolve(null as unknown))
const branchExportStream = mock(() => new Response("a;b\r\n").body as ReadableStream<Uint8Array>)

await installTransparentMock(mock, "@/lib/auth", { requireWritableWorkshop }, { beforeEach, afterAll })
await installTransparentMock(
  mock,
  "@/lib/branches/branch-export-db",
  { resolveBranchExportTarget, branchExportStream },
  { beforeEach, afterAll },
)

const { GET } = await import("./route")

const owner: Session = { user: { id: "u1", role: "owner" }, workshop: { id: "main", organizationId: "org" } }
const call = (type: string | null = "customers", id = "b1") =>
  GET(new Request(`http://localhost/api/branches/${id}/export${type ? `?type=${type}` : ""}`), {
    params: Promise.resolve({ id }),
  })

describe("GET /api/branches/[id]/export", () => {
  beforeEach(() => {
    auditCreate.mockClear()
    requireWritableWorkshop.mockReset()
    resolveBranchExportTarget.mockReset()
    branchExportStream.mockClear()
    requireWritableWorkshop.mockResolvedValue(owner)
    resolveBranchExportTarget.mockResolvedValue({
      ok: true,
      branch: { id: "b1", name: "Çankaya Şube" },
      accountWorkshopId: "main",
    })
  })

  test("taklit modunda 403", async () => {
    requireWritableWorkshop.mockResolvedValue({ ...owner, user: { ...owner.user, impersonatorAdminId: "admin" } })
    expect((await call()).status).toBe(403)
    expect(auditCreate).not.toHaveBeenCalled()
  })

  test("sahip olmayan 403", async () => {
    requireWritableWorkshop.mockResolvedValue({ ...owner, user: { id: "u2", role: "admin" } })
    expect((await call()).status).toBe(403)
    expect(auditCreate).not.toHaveBeenCalled()
  })

  test("geçersiz ya da eksik type 400", async () => {
    expect((await call("secrets")).status).toBe(400)
    expect((await call(null)).status).toBe(400)
    expect(resolveBranchExportTarget).not.toHaveBeenCalled()
    expect(auditCreate).not.toHaveBeenCalled()
  })

  test("çözümleyici hata durumu aynen geçer ve denetim kaydı yazılmaz", async () => {
    for (const status of [403, 404, 409]) {
      resolveBranchExportTarget.mockResolvedValue({ ok: false, status, error: "hata" })
      const res = await call()
      expect(res.status).toBe(status)
      expect(await res.json()).toEqual({ error: "hata" })
    }
    expect(auditCreate).not.toHaveBeenCalled()
  })

  test("kapı hatası 4xx olarak döner, kayıt yazılmaz", async () => {
    const { PermissionError } = await import("@/lib/rbac")
    requireWritableWorkshop.mockRejectedValue(new PermissionError("yetki yok"))
    expect((await call()).status).toBe(403)
    expect(auditCreate).not.toHaveBeenCalled()
  })

  test("başarıda denetim kaydı yazılır ve başlıklar doğrudur", async () => {
    const res = await call("orders")
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("text/csv;charset=utf-8")
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    const disposition = res.headers.get("Content-Disposition") ?? ""
    expect(disposition).toMatch(/^attachment; filename="bakimx-cankaya-sube-is-emirleri-\d{4}-\d{2}-\d{2}\.csv"$/)
    expect(branchExportStream).toHaveBeenCalledWith("orders", "b1")
    expect(auditCreate).toHaveBeenCalledTimes(1)
    const [arg] = auditCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }]
    expect(arg.data).toMatchObject({
      workshopId: "main",
      actorUserId: "u1",
      entityType: "Workshop",
      entityId: "b1",
      action: "branch_data_exported",
    })
    expect(JSON.parse(String(arg.data.metadataJson))).toEqual({ branchId: "b1", branchName: "Çankaya Şube", dataset: "orders" })
  })
})
