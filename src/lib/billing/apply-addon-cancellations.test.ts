import { beforeEach, describe, expect, mock, test } from "bun:test"
import { Prisma } from "@prisma/client"
import { addonFeaturesFor } from "@/lib/billing/addon-pricing"
import { serializeAddonCancellations, type AddonCancellationEntry } from "@/lib/billing/addon-cancellation"

/**
 * #1052 — vadesi gelmiş dönem sonu iptallerinin uygulanması. DB'siz: `@/lib/db`
 * bellek-içi taklit edilir (kendi test dosyası yok); `resolveBillingAccount`
 * GERÇEK koşar.
 */

type W = {
  id: string
  organizationId: string | null
  kind: "customer"
  createdAt: Date
  addons: string[]
  paidAddons: string[]
  addonCancellations: unknown
  extraBranchSlots: number
  paidBranchSlots: number
}

let workshops: W[] = []
let audits: { action: string; meta: Record<string, unknown> }[] = []
let lockedIds: string[] = []
let branchLockIds: string[] = []
let failOn: string | null = null

const tx = {
  $queryRaw: async (_s: TemplateStringsArray, arg: unknown) => {
    if (typeof arg === "string") lockedIds.push(arg)
    else branchLockIds.push(...((arg as { values: string[] }).values))
    return []
  },
  workshop: {
    findUnique: async ({ where }: { where: { id: string } }) => {
      if (where.id === failOn) throw new Error("boom")
      return workshops.find((w) => w.id === where.id) ?? null
    },
    findMany: async ({ where }: { where: { organizationId?: string; id?: { in: string[] } } }) =>
      workshops.filter((w) => (where.id ? where.id.in.includes(w.id) : w.organizationId === where.organizationId)),
    update: async ({ where, data }: { where: { id: string }; data: Partial<W> }) => {
      Object.assign(workshops.find((w) => w.id === where.id) as W, data)
    },
  },
  auditLog: {
    create: async ({ data }: { data: { action: string; metadataJson: string } }) => {
      audits.push({ action: data.action, meta: JSON.parse(data.metadataJson) as Record<string, unknown> })
    },
  },
}

mock.module("@/lib/db", () => ({
  prisma: {
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    workshop: {
      // Sorgu süzgeci (`addonCancellations: { not: DbNull }`) taklitte NULL olmayan satırlardır.
      findMany: async () => workshops.filter((w) => w.addonCancellations !== null && w.addonCancellations !== Prisma.DbNull),
    },
  },
}))

const { applyDueAddonCancellations, applyDueAddonCancellationsTx } = await import("./apply-addon-cancellations")

const now = new Date("2026-03-01T09:00:00Z")
const day = 86_400_000
const inDays = (n: number) => new Date(now.getTime() + n * day)
const VIN = addonFeaturesFor(["vinLookup"])
const OCR = addonFeaturesFor(["ocrIntake"])

function entry(key: AddonCancellationEntry["key"], effectiveAt: Date): AddonCancellationEntry {
  return { key, quantity: 1, effectiveAt, requestedAt: inDays(-10), requestedByUserId: "u1" }
}
const json = (...entries: AddonCancellationEntry[]) => serializeAddonCancellations(entries)

function ws(id: string, createdAt: number, over: Partial<W> = {}): W {
  return {
    id,
    organizationId: "org",
    kind: "customer",
    createdAt: new Date(createdAt),
    addons: [...VIN, ...OCR],
    paidAddons: [],
    addonCancellations: null,
    extraBranchSlots: 0,
    paidBranchSlots: 0,
    ...over,
  }
}

beforeEach(() => {
  workshops = [
    ws("w1", 1, { paidAddons: ["vinLookup", "ocrIntake"] }),
    ws("w2", 2),
    ws("w3", 3),
  ]
  audits = []
  lockedIds = []
  branchLockIds = []
  failOn = null
})

describe("applyDueAddonCancellationsTx", () => {
  test("vadesi gelen iptal: anahtar paidAddons'tan, özellikleri TÜM şubelerden düşer; liste boşalınca NULL", async () => {
    workshops[0].addonCancellations = json(entry("vinLookup", inDays(-1)))
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedKeys).toEqual(["vinLookup"])
    expect(workshops[0].paidAddons).toEqual(["ocrIntake"])
    for (const w of workshops) {
      for (const f of VIN) expect(w.addons).not.toContain(f)
      for (const f of OCR) expect(w.addons).toContain(f)
    }
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
    expect(lockedIds).toEqual(["w1", "w1"])
    expect(branchLockIds).toEqual(["w2", "w3"])
    expect(audits).toEqual([
      {
        action: "billing_addon_cancellation_applied",
        meta: expect.objectContaining({ key: "vinLookup", applied: true, requestedByUserId: "u1" }),
      },
    ])
  })

  test("şube id'si gelirse hiçbir kilit alınmaz ve hiçbir şey yazılmaz (hesap → şube kilit sırası, #1127)", async () => {
    workshops[1].addonCancellations = json(entry("vinLookup", inDays(-1)))
    workshops[1].paidAddons = ["vinLookup"]
    const res = await applyDueAddonCancellationsTx(tx as never, "w2", now)
    expect(res.removedKeys).toEqual([])
    expect(lockedIds).toEqual([])
    expect(branchLockIds).toEqual([])
    expect(workshops[1].paidAddons).toEqual(["vinLookup"])
    expect(audits).toEqual([])
  })

  test("vadesi gelmemiş iptal dokunulmadan kalır (erken yenileme özelliği effectiveAt'e kadar korur)", async () => {
    const pending = json(entry("vinLookup", inDays(3)))
    workshops[0].addonCancellations = pending
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedKeys).toEqual([])
    expect(workshops[0].paidAddons).toEqual(["vinLookup", "ocrIntake"])
    expect(workshops[0].addonCancellations).toBe(pending)
    for (const f of VIN) expect(workshops[1].addons).toContain(f)
    expect(audits).toEqual([])
  })

  test("biri vadesi gelmiş, biri gelmemiş: yalnız vadesi gelen uygulanır, öteki listede kalır", async () => {
    workshops[0].addonCancellations = json(entry("vinLookup", now), entry("ocrIntake", inDays(5)))
    await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(workshops[0].paidAddons).toEqual(["ocrIntake"])
    expect(workshops[0].addonCancellations).toEqual(json(entry("ocrIntake", inDays(5))))
  })

  test("iki iptal birlikte uygulanınca her denetim kaydı yalnız kendi kapanan özelliklerini yazar", async () => {
    workshops[0].addonCancellations = json(entry("vinLookup", now), entry("ocrIntake", now))
    await applyDueAddonCancellationsTx(tx as never, "w1", now)
    const byKey = new Map(audits.map((a) => [(a.meta as { key: string }).key, a.meta as { removedFeatures: string[] }]))
    expect([...(byKey.get("vinLookup")?.removedFeatures ?? [])].sort()).toEqual([...VIN].sort())
    expect([...(byKey.get("ocrIntake")?.removedFeatures ?? [])].sort()).toEqual([...OCR].sort())
  })

  test("satın alınmamış görünen girdi (admin sonradan kaldırmış) yalnız listeden düşer, özellik silinmez", async () => {
    workshops[0].paidAddons = ["ocrIntake"]
    workshops[0].addonCancellations = json(entry("vinLookup", inDays(-1)))
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedKeys).toEqual([])
    for (const f of VIN) expect(workshops[1].addons).toContain(f)
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
    expect(audits[0]?.meta).toMatchObject({ key: "vinLookup", applied: false, removedFeatures: [] })
    expect(branchLockIds).toEqual([])
  })

  test("iptal listesi olmayan atölyede hiçbir şey yazmaz", async () => {
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedKeys).toEqual([])
    expect(workshops[0].paidAddons).toEqual(["vinLookup", "ocrIntake"])
    expect(audits).toEqual([])
  })
})

describe("ek şube hakkı iptali uygulaması (#1122)", () => {
  const branchEntry = (quantity: number, effectiveAt: Date = inDays(-1)): AddonCancellationEntry => ({
    ...entry("multiBranch", effectiveAt),
    quantity,
  })
  /** w1 hesap; w2..w(n) şube. Hesap: 4 limit (3 ücretli + 1 tanımlı). */
  function setup(opts: { used: number; cancel: AddonCancellationEntry; paid?: number; extra?: number }) {
    workshops = [
      ws("w1", 1, {
        addons: [...VIN, "multiBranch"],
        paidAddons: ["vinLookup", "multiBranch"],
        extraBranchSlots: opts.extra ?? 4,
        paidBranchSlots: opts.paid ?? 3,
        addonCancellations: json(opts.cancel),
      }),
      ...Array.from({ length: opts.used }, (_, i) => ws(`b${i}`, 10 + i, { addons: [...VIN, "multiBranch"] })),
    ]
  }

  test("limit ve ücretli hak birlikte Q düşer; özellik, paidAddons ve tanımlı hak değişmez; girdi listeden düşer", async () => {
    setup({ used: 1, cancel: branchEntry(2) })
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res).toEqual({ removedKeys: [], removedBranchSlots: 2 })
    expect(workshops[0].extraBranchSlots).toBe(2)
    expect(workshops[0].paidBranchSlots).toBe(1)
    // tanımlı hak = limit - ücretli: önce 1, sonra 1
    expect(workshops[0].paidAddons).toEqual(["vinLookup", "multiBranch"])
    expect(workshops[0].addons).toContain("multiBranch")
    expect(workshops[1].addons).toContain("multiBranch")
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
    expect(audits).toEqual([
      {
        action: "billing_addon_cancellation_applied",
        meta: expect.objectContaining({
          key: "multiBranch",
          quantity: 2,
          appliedQuantity: 2,
          extraBranchSlots: { before: 4, after: 2 },
          paidBranchSlots: { before: 3, after: 1 },
          used: 1,
          applied: true,
          requestedByUserId: "u1",
        }),
      },
    ])
  })

  test("ikinci çalıştırma bir şey yapmaz (çift düşüm yok)", async () => {
    setup({ used: 0, cancel: branchEntry(2) })
    await applyDueAddonCancellationsTx(tx as never, "w1", now)
    const again = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(again).toEqual({ removedKeys: [], removedBranchSlots: 0 })
    expect(workshops[0].extraBranchSlots).toBe(2)
    expect(workshops[0].paidBranchSlots).toBe(1)
    expect(audits).toHaveLength(1)
  })

  test("admin ücretli hakkı sonradan düşürdüyse yalnız kalan ücretli hak kapanır", async () => {
    setup({ used: 0, cancel: branchEntry(3), paid: 1, extra: 4 })
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedBranchSlots).toBe(1)
    expect(workshops[0].extraBranchSlots).toBe(3)
    expect(workshops[0].paidBranchSlots).toBe(0)
  })

  test("kullanım limiti aşacaksa adet kullanıma göre kırpılır; hiç kapanmazsa sayaçlar aynı kalır ve denetim applied:false", async () => {
    setup({ used: 3, cancel: branchEntry(2) })
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedBranchSlots).toBe(1)
    expect(workshops[0].extraBranchSlots).toBe(3)
    expect(workshops[0].paidBranchSlots).toBe(2)

    setup({ used: 4, cancel: branchEntry(2) })
    audits = []
    const none = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(none.removedBranchSlots).toBe(0)
    expect(workshops[0].extraBranchSlots).toBe(4)
    expect(workshops[0].paidBranchSlots).toBe(3)
    expect(workshops[0].addonCancellations).toBe(Prisma.DbNull)
    expect(audits[0]?.meta).toMatchObject({ appliedQuantity: 0, applied: false })
  })

  test("vadesi gelmemiş ek şube girdisi dokunulmadan kalır", async () => {
    setup({ used: 0, cancel: branchEntry(2, inDays(4)) })
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res.removedBranchSlots).toBe(0)
    expect(workshops[0].extraBranchSlots).toBe(4)
    expect(workshops[0].paidBranchSlots).toBe(3)
  })

  test("vadesi gelmiş hesap lisansı iptali ile birlikte: ikisi de uygulanır, sayaç anahtar sayısına eklenir", async () => {
    setup({ used: 0, cancel: branchEntry(1) })
    workshops[0].addonCancellations = json(branchEntry(1), entry("vinLookup", inDays(-1)))
    const res = await applyDueAddonCancellationsTx(tx as never, "w1", now)
    expect(res).toEqual({ removedKeys: ["vinLookup"], removedBranchSlots: 1 })
    expect(workshops[0].paidAddons).toEqual(["multiBranch"])
    expect(workshops[0].extraBranchSlots).toBe(3)
  })
})

describe("applyDueAddonCancellations (cron / faturalama action'ları)", () => {
  test("yalnız vadesi gelmiş hesapları işler ve sayar", async () => {
    workshops = [
      ws("a1", 1, { organizationId: "A", paidAddons: ["vinLookup"], addonCancellations: json(entry("vinLookup", now)) }),
      ws("b1", 2, { organizationId: "B", paidAddons: ["ocrIntake"], addonCancellations: json(entry("ocrIntake", inDays(2))) }),
      ws("c1", 3, { organizationId: "C", paidAddons: ["vinLookup"] }),
    ]
    const res = await applyDueAddonCancellations({ kind: "customer" }, now)
    expect(res).toEqual({ accounts: 1, keys: 1, errors: [] })
    expect(workshops[0].paidAddons).toEqual([])
    expect(workshops[1].paidAddons).toEqual(["ocrIntake"])
  })

  test("bir hesaptaki hata ötekini durdurmaz", async () => {
    workshops = [
      ws("a1", 1, { organizationId: "A", paidAddons: ["vinLookup"], addonCancellations: json(entry("vinLookup", now)) }),
      ws("b1", 2, { organizationId: "B", paidAddons: ["vinLookup"], addonCancellations: json(entry("vinLookup", now)) }),
    ]
    failOn = "a1"
    const res = await applyDueAddonCancellations({ kind: "customer" }, now)
    expect(res.accounts).toBe(1)
    expect(res.errors).toEqual(["a1: boom"])
    expect(workshops[1].paidAddons).toEqual([])
  })
})
