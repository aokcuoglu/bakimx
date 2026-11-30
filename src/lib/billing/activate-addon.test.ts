import { beforeEach, describe, expect, mock, test } from "bun:test"
import type { BillingOrder } from "@prisma/client"

/**
 * #829 — ek özellik aktivasyonu. DB'siz: prisma `mock.module` ile bellek-içi
 * taklit edilir (`@/lib/db` ve `@/lib/audit`ın kendi test dosyası yok).
 * `resolveBillingAccount` GERÇEK koşar; taklit tx ona `workshop.findMany` verir.
 */

type W = {
  id: string
  organizationId: string | null
  kind: "customer"
  createdAt: Date
  planTier: string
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
let claimWrites: Record<string, unknown>[] = []
let audits: string[] = []
let auditMeta: Record<string, unknown>[] = []
let lockedIds: string[] = []
let branchLockIds: string[] = []

const tx = {
  $queryRaw: async (_s: TemplateStringsArray, arg: unknown) => {
    if (typeof arg === "string") lockedIds.push(arg)
    else branchLockIds.push(...((arg as { values: string[] }).values))
    return []
  },
  workshop: {
    findUnique: async ({ where }: { where: { id: string } }) => workshops.find((w) => w.id === where.id) ?? null,
    findMany: async ({ where }: { where: { organizationId?: string; id?: { in: string[] } } }) =>
      workshops.filter((w) => (where.id ? where.id.in.includes(w.id) : w.organizationId === where.organizationId)),
    update: async ({ where, data }: { where: { id: string }; data: Partial<W> }) => {
      Object.assign(workshops.find((w) => w.id === where.id) as W, data)
    },
  },
  billingOrder: {
    updateMany: async ({ where, data }: { where: { status: string }; data: Record<string, unknown> }) => {
      if (orderStatus !== where.status) return { count: 0 }
      orderStatus = data.status as string
      claimWrites.push(data)
      return { count: 1 }
    },
  },
}

mock.module("@/lib/db", () => ({
  prisma: { $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
}))
mock.module("@/lib/audit", () => ({
  AuditLogAction: async (_w: string, _u: unknown, _e: string, _id: string, action: string, meta?: string) => {
    audits.push(action)
    auditMeta.push(meta ? (JSON.parse(meta) as Record<string, unknown>) : {})
  },
}))

const { activateAddonOrder, applyAddonEntitlementsTx } = await import("./activate-addon")

const FUTURE = new Date(Date.now() + 10 * 86_400_000)
const lines = [{ key: "vinLookup", name: "Şaseden parça", quantity: 1, unitAmountMinor: 1000, amountMinor: 1000 }]

function order(over: Partial<BillingOrder> = {}): BillingOrder {
  return {
    id: "o1",
    workshopId: "w1",
    type: "addon",
    planTier: "pro",
    billingCycle: "monthly",
    amountMinor: 1000,
    addonLines: lines,
    status: "pending_payment",
    ...over,
  } as unknown as BillingOrder
}
const opts = { actor: "payment", confirmedByEmail: "tami" } as const

function ws(id: string, createdAt: number, over: Partial<W> = {}): W {
  return {
    id,
    organizationId: "org",
    kind: "customer",
    createdAt: new Date(createdAt),
    planTier: "pro",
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
  workshops = [ws("w1", 1), ws("w2", 2), ws("w3", 3)]
  orderStatus = "pending_payment"
  claimWrites = []
  audits = []
  auditMeta = []
  lockedIds = []
  branchLockIds = []
})

describe("activateAddonOrder", () => {
  test("hesabın TÜM atölyelerine addons yazar, paidAddons yalnız hesap atölyesinde", async () => {
    const res = await activateAddonOrder(order(), opts)
    expect(res.ok).toBe(true)
    for (const w of workshops) expect(w.addons).toEqual(["vinLookup", "partsCatalog"])
    expect(workshops[0].paidAddons).toEqual(["vinLookup"])
    expect(workshops[1].paidAddons).toEqual([])
    expect(audits).toEqual(["billing_addon_order_confirmed"])
  })

  test("mevcut addons ve paidAddons ile birleşir, tekrar etmez", async () => {
    workshops[0].addons = ["ocrIntake"]
    workshops[0].paidAddons = ["ocrIntake"]
    workshops[1].addons = ["vinLookup"]
    await activateAddonOrder(order(), opts)
    expect(workshops[0].addons).toEqual(["vinLookup", "partsCatalog", "ocrIntake"])
    expect(workshops[1].addons).toEqual(["vinLookup", "partsCatalog"])
    expect(workshops[0].paidAddons).toEqual(["ocrIntake", "vinLookup"])
  })

  test("paket, dönem sonu ve koltuklara dokunmaz; siparişe dönem sonunu yazar", async () => {
    await activateAddonOrder(order(), opts)
    expect(workshops[0].planTier).toBe("pro")
    expect(workshops[0].currentPeriodEnd).toBe(FUTURE)
    expect(workshops[0].extraSeats).toBe(0)
    expect(claimWrites[0]).toMatchObject({ status: "confirmed", periodEnd: FUTURE, confirmedByEmail: "tami" })
    // Hesap satırı önce (sipariş girişinde, sonra hak yazımında yeniden); şubeler hesapsız ve sıralı.
    expect(lockedIds).toEqual(["w1", "w1"])
    expect(branchLockIds).toEqual([...branchLockIds].sort())
    expect(branchLockIds).not.toContain("w1")
    expect(branchLockIds).toContain("w2")
  })

  test("ikinci çağrı talebi kaybeder (idempotent) ve tekrar yazmaz", async () => {
    expect((await activateAddonOrder(order(), opts)).ok).toBe(true)
    workshops[1].addons = []
    const second = await activateAddonOrder(order(), opts)
    expect(second).toEqual({ ok: false, error: "Bu sipariş zaten işlenmiş." })
    expect(workshops[1].addons).toEqual([])
    expect(audits).toHaveLength(1)
  })

  test("dönem bitmişse etkinleştirmez ve sipariş beklemede kalır", async () => {
    workshops[0].currentPeriodEnd = new Date(Date.now() - 1000)
    const res = await activateAddonOrder(order(), opts)
    expect(res.ok).toBe(false)
    expect(orderStatus).toBe("pending_payment")
    expect(workshops[1].addons).toEqual([])
  })

  test("okunamayan kalemde reddeder", async () => {
    const res = await activateAddonOrder(order({ addonLines: null }), opts)
    expect(res.ok).toBe(false)
  })
})

describe("applyAddonEntitlementsTx (#1049)", () => {
  test("admin tarafından kapatılmış özellikleri yeniden açar, paidAddons'u birleştirir", async () => {
    workshops[0].paidAddons = ["ocrIntake"]
    workshops[1].addons = ["ocrIntake"]
    await applyAddonEntitlementsTx(
      tx as never,
      { id: "w1", organizationId: "org", paidAddons: ["ocrIntake"] },
      ["vinLookup", "ocrIntake"],
    )
    for (const w of workshops) expect(w.addons).toEqual(["vinLookup", "partsCatalog", "ocrIntake"])
    expect(workshops[0].paidAddons).toEqual(["ocrIntake", "vinLookup"])
    expect(workshops[1].paidAddons).toEqual([])
    expect(branchLockIds).toEqual([...branchLockIds].sort())
  })
})

describe("ödenmiş kalem bekleyen iptali geçersiz kılar (#1052)", () => {
  // Sabit an: her çağrıda `new Date()` ms sınırında farklı değer üretip karşılaştırmayı oynatıyordu.
  const REQUESTED_AT = new Date(FUTURE.getTime() - 20 * 86_400_000).toISOString()
  const entry = (key: string) => ({
    key,
    quantity: 1,
    effectiveAt: FUTURE.toISOString(),
    requestedAt: REQUESTED_AT,
    requestedByUserId: "u1",
  })

  test("yenilemede ödenen anahtarın iptali düşer, ötekiler kalır", async () => {
    workshops[0].paidAddons = ["vinLookup", "ocrIntake"]
    workshops[0].addonCancellations = [entry("vinLookup"), entry("ocrIntake")]
    await applyAddonEntitlementsTx(
      tx as never,
      { id: "w1", organizationId: "org", paidAddons: ["vinLookup", "ocrIntake"] },
      ["vinLookup"],
    )
    expect(workshops[0].addonCancellations).toEqual([entry("ocrIntake")])
  })

  test("ek şube girdisi (#1122) ödenen multiBranch kalemiyle düşmez; vin/ocr yine geçersiz kılınır", async () => {
    workshops[0].paidAddons = ["vinLookup", "ocrIntake", "multiBranch"]
    workshops[0].addonCancellations = [entry("vinLookup"), entry("multiBranch"), entry("ocrIntake")]
    await applyAddonEntitlementsTx(
      tx as never,
      { id: "w1", organizationId: "org", paidAddons: ["vinLookup", "ocrIntake", "multiBranch"] },
      ["vinLookup", "multiBranch", "ocrIntake"],
    )
    expect(workshops[0].addonCancellations).toEqual([entry("multiBranch")])
  })

  test("ek özellik siparişi aynı anahtarın son iptalini kaldırır (sütun NULL olur)", async () => {
    workshops[0].addonCancellations = [entry("vinLookup")]
    await activateAddonOrder(order(), opts)
    const { Prisma } = await import("@prisma/client")
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
  })

  test("iptal listesi yoksa sütuna yazmaz", async () => {
    await activateAddonOrder(order(), opts)
    expect("addonCancellations" in workshops[0]).toBe(false)
  })
})

describe("ek şube hakkı aktivasyonu (#1087)", () => {
  const slotLines = (quantity: number) => [
    { key: "multiBranch", name: "Çoklu şube", quantity, unitAmountMinor: 1000, amountMinor: 1000 * quantity },
  ]

  test("N adet hem limiti hem ücretli sayıyı N artırır; denetim kaydı delta'yı taşır", async () => {
    workshops[0].extraBranchSlots = 2 // admin'in tanımladığı ücretsiz haklar
    const res = await activateAddonOrder(order({ addonLines: slotLines(3) }), opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(5)
    expect(workshops[0].paidBranchSlots).toBe(3)
    expect(workshops[0].paidAddons).toEqual(["multiBranch"])
    for (const w of workshops) expect(w.addons).toContain("multiBranch")
    expect(auditMeta[0]).toMatchObject({ branchSlotsDelta: 3, slotsClamped: false })
  })

  test("şube başına olmayan sipariş hak sütunlarına dokunmaz", async () => {
    workshops[0].extraBranchSlots = 4
    workshops[0].paidBranchSlots = 1
    await activateAddonOrder(order(), opts)
    expect(workshops[0].extraBranchSlots).toBe(4)
    expect(workshops[0].paidBranchSlots).toBe(1)
    expect(auditMeta[0]).toMatchObject({ branchSlotsDelta: 0, slotsClamped: false })
  })

  test("20'yi aşan ödenmiş sipariş 20'ye çekilir, düşmez ve slotsClamped kaydedilir", async () => {
    workshops[0].extraBranchSlots = 19
    workshops[0].paidBranchSlots = 19
    const res = await activateAddonOrder(order({ addonLines: slotLines(3) }), opts)
    expect(res.ok).toBe(true)
    expect(workshops[0].extraBranchSlots).toBe(20)
    expect(workshops[0].paidBranchSlots).toBe(20)
    expect(auditMeta[0]).toMatchObject({ branchSlotsDelta: 3, slotsClamped: true })
  })

  test("çift callback hakkı iki kez eklemez", async () => {
    await activateAddonOrder(order({ addonLines: slotLines(2) }), opts)
    const second = await activateAddonOrder(order({ addonLines: slotLines(2) }), opts)
    expect(second.ok).toBe(false)
    expect(workshops[0].extraBranchSlots).toBe(2)
    expect(workshops[0].paidBranchSlots).toBe(2)
  })

  test("anahtar yolu (paket yenilemesi) delta vermeden hak eklemez", async () => {
    workshops[0].extraBranchSlots = 3
    workshops[0].paidBranchSlots = 3
    await applyAddonEntitlementsTx(tx as never, { id: "w1", organizationId: "org", paidAddons: [] }, ["multiBranch"])
    expect(workshops[0].extraBranchSlots).toBe(3)
    expect(workshops[0].paidBranchSlots).toBe(3)
    expect(workshops[0].paidAddons).toEqual(["multiBranch"])
  })
})
