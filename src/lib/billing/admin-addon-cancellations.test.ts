import { describe, expect, test } from "bun:test"
import {
  BRANCH_SLOT_CANCELLATION_NAME,
  buildAdminAddonCancellationRows,
  pruneBranchSlotCancellation,
  pruneMootAddonCancellations,
} from "@/lib/billing/admin-addon-cancellations"
import { addonName, serializeAddonCancellations, type AddonCancellationEntry } from "@/lib/billing/addon-cancellation"
import { addonFeaturesFor } from "@/lib/billing/addon-pricing"

const now = new Date("2026-03-01T09:00:00Z")
const day = 86_400_000
const inDays = (n: number) => new Date(now.getTime() + n * day)
const periodEnd = inDays(20)

function entry(key: AddonCancellationEntry["key"], quantity = 1, effectiveAt: Date = periodEnd): AddonCancellationEntry {
  return { key, quantity, effectiveAt, requestedAt: inDays(-5), requestedByUserId: "u1" }
}

const branchOn = [...addonFeaturesFor(["multiBranch"])]
const all = [...addonFeaturesFor(["vinLookup", "ocrIntake", "multiBranch"])]

describe("pruneBranchSlotCancellation", () => {
  test("ücretli hak 0'a inince ek şube girdisi silinir, öteki girdi kalır", () => {
    const vin = entry("vinLookup")
    const r = pruneBranchSlotCancellation([vin, entry("multiBranch", 2)], 0)
    expect(r.changed).toBe(true)
    expect(r.kept).toEqual([vin])
    expect(r.branchSlot).toEqual({ before: 2, after: 0 })
  })

  test("adet ücretli haktan büyükse ona kırpılır (3 → 1)", () => {
    const r = pruneBranchSlotCancellation([entry("multiBranch", 3)], 1)
    expect(r.changed).toBe(true)
    expect(r.kept).toEqual([entry("multiBranch", 1)])
    expect(r.branchSlot).toEqual({ before: 3, after: 1 })
  })

  test("adet ücretli hakka eşit ya da küçükse değişmez", () => {
    for (const paid of [2, 5]) {
      const r = pruneBranchSlotCancellation([entry("multiBranch", 2)], paid)
      expect(r.changed).toBe(false)
      expect(r.kept).toEqual([entry("multiBranch", 2)])
      expect(r.branchSlot).toBeNull()
    }
  })

  test("ek şube girdisi yoksa hiçbir şey değişmez", () => {
    const r = pruneBranchSlotCancellation([entry("vinLookup")], 0)
    expect(r).toEqual({ kept: [entry("vinLookup")], changed: false, branchSlot: null })
  })
})

describe("pruneMootAddonCancellations", () => {
  const base = { addons: all, extraBranchSlots: 5, paidBranchSlots: 3 }

  test("multiBranch özelliği kapalıysa ek şube girdisi düşer (paidAddons'tan bağımsız)", () => {
    const r = pruneMootAddonCancellations({
      ...base,
      addons: [...addonFeaturesFor(["vinLookup"])],
      paidAddons: [],
      entries: [entry("multiBranch", 2)],
    })
    expect(r.changed).toBe(true)
    expect(r.kept).toEqual([])
    expect(r.dropped).toEqual([entry("multiBranch", 2)])
    expect(r.branchSlot).toEqual({ before: 2, after: 0 })
  })

  test("ücretli olmayan vin girdisi düşer, ücretli vin girdisi kalır", () => {
    const entries = [entry("vinLookup"), entry("ocrIntake")]
    const r = pruneMootAddonCancellations({ ...base, paidAddons: ["ocrIntake"], entries })
    expect(r.changed).toBe(true)
    expect(r.kept).toEqual([entry("ocrIntake")])
    expect(r.dropped).toEqual([entry("vinLookup")])

    const kept = pruneMootAddonCancellations({ ...base, paidAddons: ["vinLookup", "ocrIntake"], entries })
    expect(kept.changed).toBe(false)
    expect(kept.kept).toEqual(entries)
    expect(kept.dropped).toEqual([])
  })

  test("vadesi geçmiş ama geçerli girdi tarihe bakılarak düşmez", () => {
    const entries = [entry("vinLookup", 1, inDays(-1)), entry("multiBranch", 2, inDays(-1))]
    const r = pruneMootAddonCancellations({ ...base, paidAddons: ["vinLookup"], entries })
    expect(r.changed).toBe(false)
    expect(r.kept).toEqual(entries)
  })

  test("ücretli hak limitle kırpılır: limit 1'e inince 3'lük girdi 1'e iner, düşmez", () => {
    const r = pruneMootAddonCancellations({
      ...base,
      extraBranchSlots: 1,
      paidAddons: [],
      entries: [entry("multiBranch", 3)],
    })
    expect(r.kept).toEqual([entry("multiBranch", 1)])
    expect(r.dropped).toEqual([])
    expect(r.branchSlot).toEqual({ before: 3, after: 1 })
  })
})

describe("buildAdminAddonCancellationRows", () => {
  const raw = (entries: AddonCancellationEntry[]) => serializeAddonCancellations(entries)
  const input = {
    paidAddons: ["vinLookup"],
    addons: all,
    extraBranchSlots: 5,
    paidBranchSlots: 2,
    currentPeriodEnd: periodEnd,
    now,
  }

  test("üç durum: vadesi gelmemiş → scheduled, geçmiş → due, anlamsız → moot", () => {
    const rows = buildAdminAddonCancellationRows({
      ...input,
      addonCancellations: raw([
        entry("vinLookup"),
        entry("multiBranch", 3, inDays(-1)),
        entry("ocrIntake", 1, inDays(-1)),
      ]),
    })
    expect(rows.map((r) => [r.key, r.state])).toEqual([
      ["vinLookup", "scheduled"],
      ["multiBranch", "due"],
      ["ocrIntake", "moot"],
    ])
    const branch = rows[1]
    expect(branch.requestedQuantity).toBe(3)
    expect(branch.effectiveQuantity).toBe(2)
    expect(rows[2].effectiveQuantity).toBe(0)
  })

  test("ücretli hak kalmayan ek şube girdisi moot (vadesi gelmemiş olsa da)", () => {
    const rows = buildAdminAddonCancellationRows({
      ...input,
      addons: [...addonFeaturesFor(["vinLookup"])],
      addonCancellations: raw([entry("multiBranch", 1)]),
    })
    expect(rows[0].state).toBe("moot")
    expect(rows[0].effectiveQuantity).toBe(0)
  })

  test("dönem effectiveAt'ten sonraya uzadıysa periodExtended", () => {
    const addonCancellations = raw([entry("vinLookup", 1, periodEnd)])
    expect(buildAdminAddonCancellationRows({ ...input, addonCancellations })[0].periodExtended).toBe(false)
    expect(
      buildAdminAddonCancellationRows({ ...input, currentPeriodEnd: inDays(50), addonCancellations })[0].periodExtended,
    ).toBe(true)
    expect(
      buildAdminAddonCancellationRows({ ...input, currentPeriodEnd: null, addonCancellations })[0].periodExtended,
    ).toBe(false)
  })

  test("ad: ek şube girdisi 'Ek şube hakkı', ötekiler katalog adı; istekçi ve tarihler taşınır", () => {
    const rows = buildAdminAddonCancellationRows({
      ...input,
      addons: branchOn,
      addonCancellations: raw([entry("multiBranch", 1), entry("vinLookup")]),
    })
    expect(rows[0].name).toBe(BRANCH_SLOT_CANCELLATION_NAME)
    expect(rows[0].name).toBe("Ek şube hakkı")
    expect(rows[1].name).toBe(addonName("vinLookup"))
    expect(rows[1].requestedByUserId).toBe("u1")
    expect(rows[1].effectiveAt).toEqual(periodEnd)
    expect(rows[1].requestedAt).toEqual(inDays(-5))
  })

  test("vinLookup paidAddons'ta ama partsCatalog addons'ta yoksa satır moot — kırpma da düşürür", () => {
    // Satır durumu ile kırpma aynı ücretli anahtar kuralını (currentPaidAddonKeys) kullanmalı:
    // "Dönem sonunda kapanacak" görünen satır ilgisiz bir kayıtla sessizce düşmemeli.
    const addons = all.filter((f) => f !== "partsCatalog")
    expect(addons).toContain("vinLookup")
    const rows = buildAdminAddonCancellationRows({
      ...input,
      addons,
      paidAddons: ["vinLookup"],
      addonCancellations: raw([entry("vinLookup")]),
    })
    expect(rows[0].state).toBe("moot")
    expect(rows[0].effectiveQuantity).toBe(0)

    const pruned = pruneMootAddonCancellations({
      entries: [entry("vinLookup")],
      paidAddons: ["vinLookup"],
      addons,
      extraBranchSlots: 5,
      paidBranchSlots: 2,
    })
    expect(pruned.dropped).toEqual([entry("vinLookup")])
  })

  test("boş/bozuk sütun satır üretmez", () => {
    expect(buildAdminAddonCancellationRows({ ...input, addonCancellations: null })).toEqual([])
    expect(buildAdminAddonCancellationRows({ ...input, addonCancellations: { x: 1 } })).toEqual([])
  })
})
