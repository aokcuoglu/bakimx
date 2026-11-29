import { beforeEach, describe, expect, mock, test } from "bun:test"
import type { BillingOrder } from "@prisma/client"

/**
 * #1049 — paket siparişi etkinleştirme: kalemler (addonLines) hesabın
 * yetkilerine yazılır, hakediş tabanı yalnız paket payıdır, kalemsiz eski
 * sipariş eskisi gibi davranır. DB'siz: prisma/audit `mock.module` ile taklit
 * edilir (ikisinin de kendi test dosyası yok); hakediş ve yetki kodu GERÇEK koşar.
 */

type W = {
  id: string
  organizationId: string | null
  kind: "customer"
  createdAt: Date
  planTier: string
  billingCycle: string | null
  extraSeats: number
  currentPeriodEnd: Date | null
  addons: string[]
  paidAddons: string[]
  extraBranchSlots: number
  paidBranchSlots: number
}

let workshops: W[] = []
let orderStatus = "pending_payment"
let commissions: Record<string, unknown>[] = []

const tx = {
  $queryRaw: async () => [],
  workshop: {
    findUnique: async ({ where, select }: { where: { id: string }; select?: Record<string, boolean> }) => {
      const row = workshops.find((w) => w.id === where.id)
      if (!row || !select) return row ?? null
      return Object.fromEntries(Object.keys(select).map((k) => [k, (row as Record<string, unknown>)[k]]))
    },
    findMany: async ({ where }: { where: { organizationId?: string; id?: { in: string[] } } }) =>
      workshops.filter((w) => (where.id ? where.id.in.includes(w.id) : w.organizationId === where.organizationId)),
    update: async ({ where, data }: { where: { id: string }; data: Partial<W> }) => {
      Object.assign(workshops.find((w) => w.id === where.id) as W, data)
    },
    updateMany: async ({ where, data }: { where: { organizationId: string; id: { not: string } }; data: Partial<W> }) => {
      const rows = workshops.filter((w) => w.organizationId === where.organizationId && w.id !== where.id.not)
      for (const w of rows) Object.assign(w, data)
      return { count: rows.length }
    },
  },
  billingOrder: {
    updateMany: async ({ where }: { where: { status: string } }) => {
      if (orderStatus !== where.status) return { count: 0 }
      orderStatus = "confirmed"
      return { count: 1 }
    },
  },
  user: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  invite: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  technician: { updateMany: async () => ({ count: 0 }) },
  auditLog: { createMany: async () => ({ count: 0 }) },
  salesCommission: {
    findUnique: async () => null,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      commissions.push(data)
      return { id: "c1" }
    },
  },
  salesLead: { findUnique: async () => ({ id: "lead1", advisorId: "adv1" }) },
  salesCommissionRule: { findFirst: async () => ({ id: "rule1", rateBps: 1000 }) },
}

let currentOrder: BillingOrder
mock.module("@/lib/db", () => ({
  prisma: {
    billingOrder: { findUnique: async () => currentOrder },
    workshop: { findUnique: async ({ where }: { where: { id: string } }) => workshops.find((w) => w.id === where.id) ?? null },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  },
}))
mock.module("@/lib/audit", () => ({ AuditLogAction: async () => undefined }))

const { activateBillingOrder } = await import("./activate")

const FUTURE = new Date(Date.now() + 10 * 86_400_000)
const line = { key: "vinLookup", name: "Şaseden parça", quantity: 1, unitAmountMinor: 39_900, amountMinor: 39_900 }
const opts = { actor: "payment", confirmedByEmail: "tami" } as const

function order(over: Record<string, unknown> = {}): BillingOrder {
  return {
    id: "o1",
    workshopId: "w1",
    type: "upgrade",
    planTier: "pro",
    previousPlanTier: "starter",
    billingCycle: "monthly",
    amountMinor: 139_900,
    addonLines: [line],
    status: "pending_payment",
    createdAt: new Date(),
    netAmountMinor: 116_583,
    ...over,
  } as unknown as BillingOrder
}

function ws(id: string, createdAt: number, over: Partial<W> = {}): W {
  return {
    id,
    organizationId: "org",
    kind: "customer",
    createdAt: new Date(createdAt),
    planTier: "starter",
    billingCycle: "monthly",
    extraSeats: 0,
    currentPeriodEnd: FUTURE,
    addons: [],
    paidAddons: [],
    extraBranchSlots: 0,
    paidBranchSlots: 0,
    ...over,
  }
}

beforeEach(() => {
  workshops = [ws("w1", 1), ws("w2", 2)]
  orderStatus = "pending_payment"
  commissions = []
})

describe("activateBillingOrder + addonLines (#1049)", () => {
  test("kalemler hesabın tüm atölyelerine addons yazar, paidAddons birleşir; paket güncellenir", async () => {
    workshops[0].paidAddons = ["ocrIntake"]
    workshops[0].addons = ["ocrIntake"]
    currentOrder = order()
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].addons).toEqual(["vinLookup", "partsCatalog", "ocrIntake"])
    expect(workshops[1].addons).toEqual(["vinLookup", "partsCatalog"])
    expect(workshops[0].paidAddons).toEqual(["ocrIntake", "vinLookup"])
    expect(workshops[1].paidAddons).toEqual([])
    expect(workshops[0].planTier).toBe("pro")
  })

  test("paket ve dönem şubelere devredilir; koltuk ve ek özellik dokunulmaz (#1050)", async () => {
    currentOrder = order({ addonLines: null, billingCycle: "yearly" })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[1].planTier).toBe("pro")
    expect(workshops[1].billingCycle).toBe("yearly")
    expect(workshops[1].currentPeriodEnd).toEqual(workshops[0].currentPeriodEnd)
    expect(workshops[1].extraSeats).toBe(0)
  })

  test("şube siparişi etkinleşirse hesap atölyesine yayılma olmaz (#1050)", async () => {
    currentOrder = order({ workshopId: "w2", addonLines: null })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].planTier).toBe("starter")
  })

  test("hakediş tabanı yalnız paket payının KDV hariç tutarıdır", async () => {
    currentOrder = order()
    await activateBillingOrder("o1", opts)
    // paket payı 139_900 − 39_900 = 100_000 brüt → 83_333 net (toplam net 116_583 değil)
    expect(commissions).toHaveLength(1)
    expect(commissions[0]).toMatchObject({ calculationBaseMinor: 83_333, calculationRateBps: 1000, calculatedAmountMinor: 8_333 })
  })

  test("kalemsiz eski sipariş eskisi gibi: addons dokunulmaz, taban siparişin net tutarı", async () => {
    workshops[0].addons = ["ocrIntake"]
    currentOrder = order({ addonLines: null, amountMinor: 100_000, netAmountMinor: 83_333 })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].addons).toEqual(["ocrIntake"])
    expect(workshops[1].addons).toEqual([])
    expect(workshops[0].paidAddons).toEqual([])
    expect(commissions[0]).toMatchObject({ calculationBaseMinor: 83_333 })
  })

  test("zaten işlenmiş sipariş hiçbir şey yazmaz", async () => {
    currentOrder = order({ status: "confirmed" })
    const res = await activateBillingOrder("o1", opts)
    expect(res).toEqual({ ok: false, error: "Bu sipariş zaten işlenmiş." })
    expect(workshops[1].addons).toEqual([])
    expect(commissions).toHaveLength(0)
  })
})

describe("yenileme ek şube hakkı eklemez (#1087)", () => {
  test("multiBranch × n kalemli yenileme hak sütunlarını değiştirmez", async () => {
    workshops[0].extraBranchSlots = 5
    workshops[0].paidBranchSlots = 3
    currentOrder = order({
      type: "renewal",
      addonLines: [{ key: "multiBranch", name: "Çoklu şube", quantity: 3, unitAmountMinor: 1000, amountMinor: 3000 }],
    })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(5)
    expect(workshops[0].paidBranchSlots).toBe(3)
  })

  const branchLine = { key: "multiBranch", name: "Çoklu şube", quantity: 4, unitAmountMinor: 1000, amountMinor: 4000 }

  test("admin multiBranch'i kapattıktan sonra yenileme: paidBranchSlots = min(limit, adet)", async () => {
    workshops[0].extraBranchSlots = 6
    workshops[0].paidBranchSlots = 0
    currentOrder = order({ type: "renewal", addonLines: [branchLine] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(6)
    expect(workshops[0].paidBranchSlots).toBe(4)
  })

  test("limit bu arada düşürüldüyse ücretli hak yeni limite kısılır", async () => {
    workshops[0].extraBranchSlots = 2
    workshops[0].paidBranchSlots = 4
    currentOrder = order({ type: "renewal", addonLines: [branchLine] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].paidBranchSlots).toBe(2)
  })
})

describe("ilk satın almada paket + ek özellik (#1053)", () => {
  const ocrLine = { key: "ocrIntake", name: "Ruhsat okuma", quantity: 1, unitAmountMinor: 24_900, amountMinor: 24_900 }

  test("denemedeki hesap: paket etkin, ek özellikler addons + paidAddons'a yazılır, hakediş yalnız paket payı", async () => {
    workshops = [ws("w1", 1, { planTier: "premium", billingCycle: null, currentPeriodEnd: null })]
    Object.assign(workshops[0], { subscriptionStatus: "trialing" })
    // paket 100_000 + kalemler 39_900 + 24_900 = 164_800 brüt
    currentOrder = order({
      type: "new_purchase",
      previousPlanTier: null,
      amountMinor: 164_800,
      netAmountMinor: 137_333,
      addonLines: [line, ocrLine],
    })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    const w = workshops[0] as W & { subscriptionStatus?: string }
    expect(w.planTier).toBe("pro")
    expect(w.subscriptionStatus).toBe("active")
    expect(w.currentPeriodEnd).toBeInstanceOf(Date)
    expect([...w.addons].sort()).toEqual(["ocrIntake", "partsCatalog", "vinLookup"])
    expect([...w.paidAddons].sort()).toEqual(["ocrIntake", "vinLookup"])
    // paket payı 100_000 brüt → 83_333 net; kalemler hakediş tabanına girmez
    expect(commissions).toHaveLength(1)
    expect(commissions[0]).toMatchObject({ calculationBaseMinor: 83_333 })

    const again = await activateBillingOrder("o1", opts)
    expect(again).toEqual({ ok: false, error: "Bu sipariş zaten işlenmiş." })
    expect(commissions).toHaveLength(1)
  })
})
