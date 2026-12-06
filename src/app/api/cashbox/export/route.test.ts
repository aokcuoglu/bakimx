import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { UnauthenticatedError } from "@/lib/auth-errors"
import { PermissionError } from "@/lib/rbac"

/** `/api/cashbox/export` sözleşmesi (#1476): bilinmeyen tür 400, no-store, kesilme uyarısı. */

let collectionRows: unknown[] = []
let receivableRows: unknown[] = []
const requestedLimits: number[] = []
let authFailure: Error | null = null
let authUser: { workshopId: string; role: string; teamPermissions?: string[] | null } = { workshopId: "ws-1", role: "owner" }

await installTransparentMock(mock, "@/lib/cashbox/feature-auth", {
  requireAuth: async () => {
    if (authFailure) throw authFailure
    return authUser
  },
}, { beforeEach, afterAll })

await installTransparentMock(mock, "@/lib/cashbox/queries", {
  getCollections: async (_ws: string, opts: { limit: number }) => {
    requestedLimits.push(opts.limit)
    return { rows: collectionRows.slice(0, opts.limit) }
  },
  getOpenReceivables: async (_ws: string, limit: number) => {
    requestedLimits.push(limit)
    return receivableRows.slice(0, limit)
  },
  getReceivableAging: async () => [],
}, { beforeEach, afterAll })

const { GET } = await import("./route")

const customer = { id: "c1", type: "individual", firstName: null, lastName: null, fullName: "Ali", companyName: null, phone: null }

function collection(i: number) {
  return {
    id: `p${i}`, amount: 100, method: "cash", status: "completed", paymentDate: "2026-12-01T09:00:00.000Z",
    referenceNo: null, note: null, cancellationReason: null, customer, serviceOrder: null,
  }
}

function receivable(i: number) {
  return {
    id: `o${i}`, workOrderNo: `WO-${i}`, customer, vehicle: { plate: "34ABC123", brand: "Ford", model: "Focus" },
    grandTotal: 100, paidAmount: 0, remainingAmount: 100, paymentStatus: "unpaid", createdAt: "2026-12-01T09:00:00.000Z",
  }
}

const call = (qs: string) => GET(new Request(`http://localhost/api/cashbox/export${qs}`))
const NOTE = "Liste 5000 satırla sınırlandı, dönemi daraltın"
const RECEIVABLES_NOTE = "Liste en yeni 5000 açık alacakla sınırlandı, tümü için yaşlandırma raporunu kullanın"

beforeEach(() => {
  collectionRows = []
  receivableRows = []
  requestedLimits.length = 0
  authFailure = null
  authUser = { workshopId: "ws-1", role: "owner" }
})

describe("GET /api/cashbox/export", () => {
  it("bilinmeyen ya da eksik type için 400 + Türkçe hata verir", async () => {
    for (const qs of ["", "?type=foo", "?type="]) {
      const res = await call(qs)
      expect(res.status).toBe(400)
      expect(res.headers.get("Cache-Control")).toBe("no-store")
      const body = (await res.json()) as { error: string }
      expect(body.error).toContain("Geçersiz")
    }
  })

  it("her CSV yanıtına no-store ekler", async () => {
    for (const type of ["collections", "receivables", "aging"]) {
      const res = await call(`?type=${type}`)
      expect(res.status).toBe(200)
      expect(res.headers.get("Cache-Control")).toBe("no-store")
      expect(res.headers.get("Content-Type")).toContain("text/csv")
      expect(res.headers.get("Content-Disposition")).toContain(`bakimx-${type}-`)
      expect(res.headers.get("X-Export-Truncated")).toBeNull()
    }
  })

  it("sınır içinde kesilme satırı ve başlığı eklemez", async () => {
    collectionRows = Array.from({ length: 5000 }, (_, i) => collection(i))
    const res = await call("?type=collections")
    expect(requestedLimits).toEqual([5001])
    expect(res.headers.get("X-Export-Truncated")).toBeNull()
    expect(await res.text()).not.toContain(NOTE)
  })

  it("tahsilatlarda 5001 satır gelirse 5000'e keser, uyarı satırı ve başlık ekler", async () => {
    collectionRows = Array.from({ length: 5001 }, (_, i) => collection(i))
    const res = await call("?type=collections")
    expect(res.headers.get("X-Export-Truncated")).toBe("1")
    const lines = (await res.text()).split("\r\n").filter(Boolean)
    expect(lines).toHaveLength(1 + 5000 + 1)
    expect(lines.at(-1)).toBe(NOTE)
  })

  it("açık alacaklarda da kesilme davranışı, alacağa özel not (#1480)", async () => {
    receivableRows = Array.from({ length: 5001 }, (_, i) => receivable(i))
    const res = await call("?type=receivables")
    expect(requestedLimits).toEqual([5001])
    expect(res.headers.get("X-Export-Truncated")).toBe("1")
    const lines = (await res.text()).split("\r\n").filter(Boolean)
    expect(lines).toHaveLength(1 + 5000 + 1)
    expect(lines.at(-1)).toBe(RECEIVABLES_NOTE)
  })

  it("kimlik kapısı tür doğrulamasından önce çalışır: oturumsuz + geçersiz type 401", async () => {
    authFailure = new UnauthenticatedError()
    const res = await call("?type=foo")
    expect(res.status).toBe(401)
  })

  it("yetki kapısı tür doğrulamasından önce çalışır: yetkisiz + geçersiz type 403", async () => {
    authFailure = new PermissionError("billing.manage")
    const res = await call("?type=foo")
    expect(res.status).toBe(403)
  })

  it("yetkisiz rol (usta, çırak) 403 + no-store alır (#1485)", async () => {
    for (const role of ["usta", "staff", "cirak"]) {
      authUser = { workshopId: "ws-1", role }
      const res = await call("?type=collections")
      expect(res.status).toBe(403)
      expect(res.headers.get("Cache-Control")).toBe("no-store")
      expect((await res.json()).error).toBe("Bu işlem için yetkiniz yok.")
    }
  })

  it("ekip izinleri kutulara göre karar verir: izinsiz ekip 403, cashbox.manage taşıyan 200", async () => {
    authUser = { workshopId: "ws-1", role: "manager", teamPermissions: ["records.manage"] }
    expect((await call("?type=aging")).status).toBe(403)
    authUser = { workshopId: "ws-1", role: "usta", teamPermissions: ["cashbox.manage"] }
    expect((await call("?type=aging")).status).toBe(200)
  })

  it("owner ve manager 200 alır", async () => {
    for (const role of ["owner", "manager"]) {
      authUser = { workshopId: "ws-1", role }
      expect((await call("?type=aging")).status).toBe(200)
    }
  })

  it("izin kapısı tür doğrulamasından önce çalışır: usta + geçersiz type 403", async () => {
    authUser = { workshopId: "ws-1", role: "usta" }
    expect((await call("?type=foo")).status).toBe(403)
  })
})
