import { expect, test } from "bun:test"
import { Prisma } from "@prisma/client"
import { addonFeaturesFor } from "@/lib/billing/addon-pricing"
import { applyAdminAddonsTx } from "@/lib/admin/apply-addons"

type Row = { id: string; organizationId: string | null; createdAt: Date; addons: string[]; paidAddons: string[]; extraBranchSlots?: number; paidBranchSlots?: number; addonCancellations?: unknown }

function fakeTx(rows: Row[], log: string[], audits: string[] = []) {
  return {
    $queryRaw: async (_s: TemplateStringsArray, arg: unknown) => {
      log.push(typeof arg === "string" ? `lock:${arg}` : `lock:${(arg as { values: string[] }).values.join(",")}`)
      return []
    },
    workshop: {
      findFirst: async ({ where }: { where: { id: string } }) => {
        log.push("read")
        return rows.find((r) => r.id === where.id) ?? null
      },
      findMany: async ({ where }: { where: { organizationId: string } }) => {
        log.push("read")
        return rows.filter((r) => r.organizationId === where.organizationId)
      },
      findUnique: async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
      updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: Partial<Row> }) => {
        log.push("write")
        for (const r of rows) if (where.id.in.includes(r.id)) Object.assign(r, data)
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        log.push("write")
        Object.assign(rows.find((r) => r.id === where.id) as Row, data)
      },
    },
    auditLog: {
      create: async ({ data }: { data: { metadataJson: string } }) => {
        log.push("audit")
        audits.push(data.metadataJson)
      },
    },
  } as unknown as Prisma.TransactionClient
}

const mk = (id: string, t: number, over: Partial<Row> = {}): Row => ({
  id,
  organizationId: "org",
  createdAt: new Date(t),
  addons: [],
  paidAddons: [],
  ...over,
})

test("önce hesap atölyesi, sonra kalan satırlar sıralı id ile kilitlenir; okuma/yazım kilitten sonra", async () => {
  const all = addonFeaturesFor(["vinLookup", "ocrIntake"])
  const rows = [mk("c", 3), mk("a", 1, { paidAddons: ["vinLookup", "ocrIntake"], addons: [...all] }), mk("b", 2, { addons: [...all] })]
  const log: string[] = []
  const without = all.filter((f) => !addonFeaturesFor(["ocrIntake"]).includes(f) || addonFeaturesFor(["vinLookup"]).includes(f))
  const res = await applyAdminAddonsTx(fakeTx(rows, log), { workshopId: "c", next: without, actorUserId: "u1" })
  expect(res.status).toBe("ok")
  expect(log.filter((l) => l.startsWith("lock:"))).toEqual(["lock:a", "lock:b,c"])
  expect(log.indexOf("write")).toBeGreaterThan(log.lastIndexOf("lock:b,c"))
  // satın alınmış anahtarın özelliği kapandı → hesap atölyesinden düştü
  expect(rows.find((r) => r.id === "a")?.paidAddons).toEqual(["vinLookup"])
})

test("hedef yoksa not_found; değişiklik yoksa yazmaz", async () => {
  const log: string[] = []
  expect((await applyAdminAddonsTx(fakeTx([], log), { workshopId: "x", next: [], actorUserId: null })).status).toBe("not_found")
  const rows = [mk("a", 1, { organizationId: null })]
  const res = await applyAdminAddonsTx(fakeTx(rows, log), { workshopId: "a", next: [], actorUserId: null })
  expect(res.status).toBe("noop")
  expect(log).not.toContain("write")
})

test("multiBranch kapanınca ücretli hak sayısı sıfırlanır, tanımlı limit kalır; denetim kaydı bunu taşır (#1087)", async () => {
  const all = addonFeaturesFor(["multiBranch"])
  const rows = [mk("a", 1, { addons: [...all], paidAddons: ["multiBranch"], extraBranchSlots: 5, paidBranchSlots: 3 })]
  const log: string[] = []
  const res = await applyAdminAddonsTx(fakeTx(rows, log), { workshopId: "a", next: [], actorUserId: "u1" })
  expect(res.status).toBe("ok")
  expect(rows[0].paidBranchSlots).toBe(0)
  expect(rows[0].extraBranchSlots).toBe(5)
})

test("admin ücretli anahtarı kapatınca o anahtarın dönem sonu iptali de düşer, ötekisi kalır (#1052)", async () => {
  const all = addonFeaturesFor(["vinLookup", "ocrIntake"])
  const entry = (key: string) => ({
    key,
    quantity: 1,
    effectiveAt: "2026-12-31T21:00:00.000Z",
    requestedAt: "2026-11-01T09:00:00.000Z",
    requestedByUserId: "u1",
  })
  const rows = [
    mk("a", 1, { paidAddons: ["vinLookup", "ocrIntake"], addons: [...all], addonCancellations: [entry("vinLookup"), entry("ocrIntake")] }),
  ]
  const next = addonFeaturesFor(["ocrIntake"])
  await applyAdminAddonsTx(fakeTx(rows, []), { workshopId: "a", next, actorUserId: "u1" })
  expect(rows[0].paidAddons).toEqual(["ocrIntake"])
  expect(rows[0].addonCancellations).toEqual([entry("ocrIntake")])

  await applyAdminAddonsTx(fakeTx(rows, []), { workshopId: "a", next: [], actorUserId: "u1" })
  expect(rows[0].addonCancellations).toBe(Prisma.DbNull)
})

test("iptal listesi değişmiyorsa sütuna yazılmaz (#1052)", async () => {
  const all = addonFeaturesFor(["vinLookup", "ocrIntake"])
  const rows = [mk("a", 1, { paidAddons: ["vinLookup", "ocrIntake"], addons: [...all] })]
  await applyAdminAddonsTx(fakeTx(rows, []), { workshopId: "a", next: addonFeaturesFor(["ocrIntake"]), actorUserId: "u1" })
  expect("addonCancellations" in rows[0]).toBe(false)
})

const branchEntry = (quantity: number) => ({
  key: "multiBranch",
  quantity,
  effectiveAt: "2026-12-31T21:00:00.000Z",
  requestedAt: "2026-11-01T09:00:00.000Z",
  requestedByUserId: "u1",
})

test("multiBranch kapanınca ek şube iptali düşer; `paidAddons`'ta multiBranch olsa da olmasa da (#1174)", async () => {
  const all = addonFeaturesFor(["multiBranch"])
  for (const paidAddons of [["multiBranch"], [] as string[]]) {
    const rows = [
      mk("a", 1, { addons: [...all], paidAddons, extraBranchSlots: 5, paidBranchSlots: 3, addonCancellations: [branchEntry(2)] }),
    ]
    const audits: string[] = []
    await applyAdminAddonsTx(fakeTx(rows, [], audits), { workshopId: "a", next: [], actorUserId: "u1" })
    expect(rows[0].addonCancellations).toBe(Prisma.DbNull)
    expect(rows[0].paidBranchSlots).toBe(0)
    const meta = JSON.parse(audits[0])
    expect(meta.cancellationsPruned.branchSlotCancellation).toEqual({ before: 2, after: 0 })
    expect(meta.cancellationsPruned.dropped).toEqual([branchEntry(2)])
  }
})

test("multiBranch açık kalırsa ek şube iptaline dokunulmaz (#1174)", async () => {
  const branch = addonFeaturesFor(["multiBranch"])
  const vin = addonFeaturesFor(["vinLookup"])
  const rows = [
    mk("a", 1, {
      addons: [...branch, ...vin],
      paidAddons: ["multiBranch"],
      extraBranchSlots: 5,
      paidBranchSlots: 3,
      addonCancellations: [branchEntry(2)],
    }),
  ]
  await applyAdminAddonsTx(fakeTx(rows, []), { workshopId: "a", next: [...branch], actorUserId: "u1" })
  expect(rows[0].addonCancellations).toEqual([branchEntry(2)])
  expect(rows[0].paidBranchSlots).toBe(3)
})

test("hesap satırına tek yazım düşer; şube satırları updateMany ile (#1174)", async () => {
  const all = addonFeaturesFor(["multiBranch"])
  const rows = [
    mk("a", 1, { addons: [...all], paidAddons: ["multiBranch"], extraBranchSlots: 5, paidBranchSlots: 3, addonCancellations: [branchEntry(2)] }),
    mk("b", 2, { addons: [...all] }),
  ]
  const log: string[] = []
  await applyAdminAddonsTx(fakeTx(rows, log), { workshopId: "a", next: [], actorUserId: "u1" })
  // updateMany (addons) + tek hesap yazımı (paidAddons + paidBranchSlots + addonCancellations)
  expect(log.filter((l) => l === "write")).toHaveLength(2)
  expect(rows[0].paidAddons).toEqual([])
  expect(rows[0].addonCancellations).toBe(Prisma.DbNull)
})
