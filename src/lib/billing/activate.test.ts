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
  addonCancellations?: unknown
}

let workshops: W[] = []
let orderStatus = "pending_payment"
let commissions: Record<string, unknown>[] = []
let auditActions: string[] = []
/** Transaction dışındaki `AuditLogAction` kayıtları (sipariş onayı). */
let outerAuditActions: string[] = []
/** `billing_order_confirmed` kaydının metadata'sı (#1121). */
let confirmedAuditMeta: Record<string, unknown> | null = null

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
  auditLog: {
    createMany: async () => ({ count: 0 }),
    create: async ({ data }: { data: { action: string } }) => {
      auditActions.push(data.action)
    },
  },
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
mock.module("@/lib/audit", () => ({
  AuditLogAction: async (_w: string, _u: string | undefined, _e: string, _id: string, action: string, meta?: string) => {
    outerAuditActions.push(action)
    if (action === "billing_order_confirmed" && meta) confirmedAuditMeta = JSON.parse(meta)
  },
}))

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
  auditActions = []
  outerAuditActions = []
  confirmedAuditMeta = null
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

describe("dönem sonu ek özellik iptali (#1052)", () => {
  const VIN = ["vinLookup", "partsCatalog"]
  const ocrLine = { key: "ocrIntake", name: "Ruhsat okuma", quantity: 1, unitAmountMinor: 19_900, amountMinor: 19_900 }
  const cancel = (key: string, effectiveAt: Date) => [
    { key, quantity: 1, effectiveAt: effectiveAt.toISOString(), requestedAt: new Date().toISOString(), requestedByUserId: "u1" },
  ]
  const paidBoth = () => {
    for (const w of workshops) w.addons = [...VIN, "ocrIntake"]
    workshops[0].paidAddons = ["vinLookup", "ocrIntake"]
    workshops[0].planTier = "pro"
  }

  test("erken yenileme: iptal edilen özellik effectiveAt'e kadar açık kalır, girdi bekler", async () => {
    paidBoth()
    const pending = cancel("vinLookup", FUTURE)
    workshops[0].addonCancellations = pending
    currentOrder = order({ type: "renewal", previousPlanTier: "pro", addonLines: [ocrLine] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].paidAddons).toEqual(["vinLookup", "ocrIntake"])
    for (const w of workshops) for (const f of VIN) expect(w.addons).toContain(f)
    expect(workshops[0].addonCancellations).toBe(pending)
    expect(workshops[0].currentPeriodEnd!.getTime()).toBeGreaterThan(FUTURE.getTime())
    expect(auditActions).toEqual([])
  })

  test("dönemi bitmiş hesap yenilenirken vadesi gelen iptal önce uygulanır", async () => {
    paidBoth()
    const past = new Date(Date.now() - 86_400_000)
    for (const w of workshops) w.currentPeriodEnd = past
    workshops[0].addonCancellations = cancel("vinLookup", past)
    currentOrder = order({ type: "renewal", previousPlanTier: "pro", addonLines: [ocrLine] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].paidAddons).toEqual(["ocrIntake"])
    for (const w of workshops) {
      for (const f of VIN) expect(w.addons).not.toContain(f)
      expect(w.addons).toContain("ocrIntake")
    }
    expect(auditActions).toEqual(["billing_addon_cancellation_applied"])
  })

  test("ödenmiş kalem aynı anahtarın bekleyen iptalini geçersiz kılar", async () => {
    paidBoth()
    workshops[0].addonCancellations = cancel("vinLookup", FUTURE)
    currentOrder = order({ type: "renewal", previousPlanTier: "pro" })
    await activateBillingOrder("o1", opts)
    const { Prisma } = await import("@prisma/client")
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
    expect(workshops[0].paidAddons).toContain("vinLookup")
  })

  test("iptal edilip dönemi biten ek özellik paketle yeniden alınır (#1053): iptal uygulanır, satın alma geri açar", async () => {
    paidBoth()
    const past = new Date(Date.now() - 86_400_000)
    for (const w of workshops) w.currentPeriodEnd = past
    workshops[0].addonCancellations = cancel("vinLookup", past)
    currentOrder = order({
      type: "renewal",
      previousPlanTier: "pro",
      addonLines: [line, ocrLine],
    })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect([...workshops[0].paidAddons].sort()).toEqual(["ocrIntake", "vinLookup"])
    for (const w of workshops) {
      for (const f of VIN) expect(w.addons).toContain(f)
      expect(w.addons).toContain("ocrIntake")
    }
    const { Prisma } = await import("@prisma/client")
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
    expect(auditActions).toEqual(["billing_addon_cancellation_applied"])
    expect(outerAuditActions).toContain("billing_order_confirmed")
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

describe("ilk satın almada ek şube hakkı (#1121)", () => {
  const branchLine = (quantity: number) => ({
    key: "multiBranch",
    name: "Çoklu şube",
    quantity,
    unitAmountMinor: 74_900,
    amountMinor: 74_900 * quantity,
  })

  test("deneme: işaretli adet limit ve ücretli hakka eklenir, özellik tüm atölyelere açılır; tekrar onay çift artırmaz", async () => {
    for (const w of workshops) Object.assign(w, { planTier: "premium", billingCycle: null, currentPeriodEnd: null, subscriptionStatus: "trialing" })
    currentOrder = order({
      type: "new_purchase",
      previousPlanTier: null,
      amountMinor: 100_000 + 149_800,
      addonLines: [branchLine(2)],
      billingSnapshot: { addedBranchSlots: 2 },
    })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(2)
    expect(workshops[0].paidBranchSlots).toBe(2)
    for (const w of workshops) expect(w.addons).toContain("multiBranch")
    expect(confirmedAuditMeta).toMatchObject({ addedBranchSlots: 2, slotsClamped: false })

    const again = await activateBillingOrder("o1", opts)
    expect(again).toEqual({ ok: false, error: "Bu sipariş zaten işlenmiş." })
    expect(workshops[0].extraBranchSlots).toBe(2)
    expect(workshops[0].paidBranchSlots).toBe(2)
  })

  test("dönemi bitmiş hesabın aynı paketi (renewal) de işareti uygular: yenilenen + eklenen", async () => {
    const past = new Date(Date.now() - 86_400_000)
    for (const w of workshops) w.currentPeriodEnd = past
    workshops[0].extraBranchSlots = 5
    workshops[0].paidBranchSlots = 3
    workshops[0].addons = ["multiBranch"]
    currentOrder = order({ type: "renewal", previousPlanTier: "pro", addonLines: [branchLine(5)], billingSnapshot: { addedBranchSlots: 2 } })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(7)
    expect(workshops[0].paidBranchSlots).toBe(5)
  })

  test("admin tanımlı ücretsiz hak korunur: ücretli kısım kalem adedine eşitlenir", async () => {
    workshops[0].extraBranchSlots = 2
    workshops[0].paidBranchSlots = 0
    currentOrder = order({ type: "new_purchase", previousPlanTier: null, addonLines: [branchLine(1)], billingSnapshot: { addedBranchSlots: 1 } })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(3)
    expect(workshops[0].paidBranchSlots).toBe(1)
  })

  test("işaret kalem adedini aşamaz", async () => {
    currentOrder = order({ type: "new_purchase", previousPlanTier: null, addonLines: [branchLine(2)], billingSnapshot: { addedBranchSlots: 9 } })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(2)
    expect(workshops[0].paidBranchSlots).toBe(2)
    expect(confirmedAuditMeta).toMatchObject({ addedBranchSlots: 2 })
  })

  test("tavan aşılırsa limit 20'ye çekilir ve kırpma denetime yazılır", async () => {
    workshops[0].extraBranchSlots = 19
    workshops[0].paidBranchSlots = 0
    currentOrder = order({ type: "new_purchase", previousPlanTier: null, addonLines: [branchLine(3)], billingSnapshot: { addedBranchSlots: 3 } })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(20)
    expect(workshops[0].paidBranchSlots).toBe(3)
    expect(confirmedAuditMeta).toMatchObject({ addedBranchSlots: 3, slotsClamped: true })
  })

  test("işaretsiz yenileme hak eklemez (#1087 davranışı)", async () => {
    workshops[0].extraBranchSlots = 5
    workshops[0].paidBranchSlots = 3
    currentOrder = order({ type: "renewal", addonLines: [branchLine(3)] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(5)
    expect(workshops[0].paidBranchSlots).toBe(3)
    expect(confirmedAuditMeta).toMatchObject({ addedBranchSlots: 0, slotsClamped: false })
  })
})

describe("bekleyen ek şube iptali ile yenileme (#1122)", () => {
  const branchCancel = (quantity: number, effectiveAt: Date) => [
    { key: "multiBranch", quantity, effectiveAt: effectiveAt.toISOString(), requestedAt: new Date().toISOString(), requestedByUserId: "u1" },
  ]
  const renewalLine = (quantity: number) => ({
    key: "multiBranch", name: "Çoklu şube", quantity, unitAmountMinor: 1000, amountMinor: quantity * 1000,
  })
  const setup = (effectiveAt: Date) => {
    for (const w of workshops) w.addons = ["multiBranch"]
    workshops[0].planTier = "pro"
    workshops[0].paidAddons = ["multiBranch"]
    workshops[0].extraBranchSlots = 3
    workshops[0].paidBranchSlots = 3
    workshops[0].addonCancellations = branchCancel(2, effectiveAt)
  }

  test("erken yenileme: kalem ücretli − Q ödenir; hak sayaçları ve girdi dokunulmaz, sonra dönem sonunda tam Q bir kez düşer", async () => {
    setup(FUTURE)
    currentOrder = order({ type: "renewal", previousPlanTier: "pro", addonLines: [renewalLine(1)] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(3)
    expect(workshops[0].paidBranchSlots).toBe(3)
    expect(workshops[0].paidAddons).toContain("multiBranch")
    const entries = workshops[0].addonCancellations as { key: string; quantity: number }[]
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ key: "multiBranch", quantity: 2 })

    const { applyDueAddonCancellationsTx } = await import("./apply-addon-cancellations")
    const later = new Date(FUTURE.getTime() + 1000)
    await applyDueAddonCancellationsTx(tx as never, "w1", later)
    expect(workshops[0].extraBranchSlots).toBe(1)
    expect(workshops[0].paidBranchSlots).toBe(1)
    await applyDueAddonCancellationsTx(tx as never, "w1", later)
    expect(workshops[0].extraBranchSlots).toBe(1)
    expect(workshops[0].paidBranchSlots).toBe(1)
  })

  test("dönemi bitmiş hesap: vadesi gelen iptal önce uygulanır, kalem kalan ücretli hakkı karşılar", async () => {
    const past = new Date(Date.now() - 86_400_000)
    setup(past)
    for (const w of workshops) w.currentPeriodEnd = past
    currentOrder = order({ type: "renewal", previousPlanTier: "pro", addonLines: [renewalLine(1)] })
    const res = await activateBillingOrder("o1", opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(1)
    expect(workshops[0].paidBranchSlots).toBe(1)
    expect(workshops[0].paidAddons).toContain("multiBranch")
    expect(auditActions).toEqual(["billing_addon_cancellation_applied"])
  })
})
