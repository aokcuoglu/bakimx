import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { BRANCH_CLOSED_CODE, BranchClosedError } from "@/lib/branches/branch-open"
import { UnauthenticatedError } from "@/lib/auth-errors"

/**
 * `GET /api/billing/orders/[id]/receipt` SÖZLEŞMESİ (#1507):
 *
 *  1. Ofis rolleri (sahip, müdür) kendi atölyesinin onaylı makbuzunu HTML alır.
 *  2. Usta/çırak/staff 403 — fatura sayfasıyla aynı sınır.
 *  3. Atölye `requireBranchAuth`tan gelir: sorgu oturum atölyesiyle kapsanır,
 *     başka atölyenin siparişi 404; bayat kapalı-şube oturumu 403 `branch_closed`.
 *  4. Oturumsuz 401. Platform yöneticisi atölye süzgeci olmadan açar.
 *  5. Onaylanmamış sipariş 404.
 *
 * DB'siz çalışır: `@/lib/db` repo konvansiyonuyla sahtelenir; `@/lib/auth` şeffaf.
 */

type SessionUser = { id: string; role: string; workshopId: string }

let sessionUser: SessionUser = { id: "u-owner", role: "owner", workshopId: "ws-1" }
let authError: Error | null = null
let isAdmin = false
let branchAuthCalls = 0
let findArgs: { where: Record<string, unknown> } | null = null

type OrderRow = {
  id: string
  workshopId: string
  status: string
  reference: string
  type: string
  planTier: string
  billingCycle: "monthly" | "yearly"
  addonLines: unknown
  amountMinor: number
  confirmedAt: Date | null
  billingSnapshot: unknown
  workshop: {
    id: string
    name: string
    invoiceTitle: string | null
    taxNumber: string | null
    taxOffice: string | null
    address: string | null
    settings: null
  }
}

const ORDERS: OrderRow[] = [
  {
    id: "ord-1",
    workshopId: "ws-1",
    status: "confirmed",
    reference: "BX-REF-1",
    type: "plan",
    planTier: "pro",
    billingCycle: "monthly",
    addonLines: null,
    amountMinor: 149_900,
    confirmedAt: new Date("2026-11-20T10:00:00Z"),
    billingSnapshot: { invoiceTitle: "Örnek Oto Ltd." },
    workshop: { id: "ws-1", name: "Örnek Oto", invoiceTitle: null, taxNumber: "1234567890", taxOffice: "Kadıköy", address: null, settings: null },
  },
  {
    id: "ord-2",
    workshopId: "ws-2",
    status: "confirmed",
    reference: "BX-REF-2",
    type: "plan",
    planTier: "pro",
    billingCycle: "yearly",
    addonLines: null,
    amountMinor: 999_900,
    confirmedAt: new Date("2026-11-21T10:00:00Z"),
    billingSnapshot: null,
    workshop: { id: "ws-2", name: "Başka Servis", invoiceTitle: null, taxNumber: null, taxOffice: null, address: null, settings: null },
  },
  {
    id: "ord-pending",
    workshopId: "ws-1",
    status: "pending_payment",
    reference: "BX-REF-3",
    type: "plan",
    planTier: "pro",
    billingCycle: "monthly",
    addonLines: null,
    amountMinor: 149_900,
    confirmedAt: null,
    billingSnapshot: null,
    workshop: { id: "ws-1", name: "Örnek Oto", invoiceTitle: null, taxNumber: null, taxOffice: null, address: null, settings: null },
  },
]

await installTransparentMock(
  mock,
  "@/lib/auth",
  {
    requireBranchAuth: async () => {
      branchAuthCalls += 1
      if (authError) throw authError
      return sessionUser
    },
  },
  { beforeEach, afterAll },
)

await installTransparentMock(mock, "@/lib/admin", { isCurrentUserAdmin: async () => isAdmin }, { beforeEach, afterAll })

mock.module("@/lib/db", () => ({
  prisma: {
    billingOrder: {
      findFirst: async (args: { where: Record<string, unknown> }) => {
        findArgs = args
        const w = args.where
        return (
          ORDERS.find(
            (o) =>
              o.id === w.id &&
              (w.status === undefined || o.status === w.status) &&
              (w.workshopId === undefined || o.workshopId === w.workshopId),
          ) ?? null
        )
      },
    },
  },
}))

const { GET } = await import("./route")

function call(id: string): Promise<Response> {
  return GET(new Request(`https://app.bakimx.com/api/billing/orders/${id}/receipt`), {
    params: Promise.resolve({ id }),
  })
}

beforeEach(() => {
  sessionUser = { id: "u-owner", role: "owner", workshopId: "ws-1" }
  authError = null
  isAdmin = false
  branchAuthCalls = 0
  findArgs = null
})

describe("GET /api/billing/orders/[id]/receipt (#1507)", () => {
  it("sahip ve müdür kendi atölyesinin makbuzunu HTML olarak alır", async () => {
    for (const role of ["owner", "manager"]) {
      sessionUser = { id: `u-${role}`, role, workshopId: "ws-1" }
      const res = await call("ord-1")
      expect(res.status).toBe(200)
      expect(res.headers.get("Content-Type")).toContain("text/html")
      const html = await res.text()
      expect(html).toContain("BX-REF-1")
      expect(html).toContain("Örnek Oto Ltd.")
    }
  })

  it("usta, çırak ve staff 403 alır; sorgu hiç yapılmaz", async () => {
    for (const role of ["usta", "cirak", "staff"]) {
      sessionUser = { id: `u-${role}`, role, workshopId: "ws-1" }
      findArgs = null
      const res = await call("ord-1")
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: "Bu işlem için yetkiniz yok." })
      expect(findArgs).toBeNull()
    }
  })

  it("başka atölyenin siparişi 404; sorgu oturum atölyesiyle kapsanır", async () => {
    const res = await call("ord-2")
    expect(res.status).toBe(404)
    expect(findArgs?.where).toEqual({ id: "ord-2", status: "confirmed", workshopId: "ws-1" })
  })

  it("bayat kapalı-şube oturumu 403 branch_closed alır", async () => {
    authError = new BranchClosedError("Şube kapalı")
    const res = await call("ord-1")
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe(BRANCH_CLOSED_CODE)
    expect(findArgs).toBeNull()
  })

  it("oturumsuz istek 401 alır", async () => {
    authError = new UnauthenticatedError()
    const res = await call("ord-1")
    expect(res.status).toBe(401)
    expect(findArgs).toBeNull()
  })

  it("platform yöneticisi atölye süzgeci olmadan her makbuzu açar", async () => {
    isAdmin = true
    const res = await call("ord-2")
    expect(res.status).toBe(200)
    expect(await res.text()).toContain("BX-REF-2")
    expect(findArgs?.where).toEqual({ id: "ord-2", status: "confirmed" })
    expect(branchAuthCalls).toBe(0)
  })

  it("onaylanmamış sipariş 404", async () => {
    const res = await call("ord-pending")
    expect(res.status).toBe(404)
    expect(findArgs?.where.status).toBe("confirmed")
  })
})
