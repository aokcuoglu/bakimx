import { expect, test } from "bun:test"
import { serializeAddonCancellations, type AddonCancellationEntry } from "@/lib/billing/addon-cancellation"
import { computeAddonMrrAfterCancellationsMinor, computeAddonMrrMinor, splitMonthRevenue } from "@/lib/billing/revenue-split"

const line = { key: "vinLookup", name: "VIN", quantity: 1, unitAmountMinor: 39_900, amountMinor: 39_900 }

test("bu ay tahsilatı paket ve ek özelliğe ayrılır", () => {
  expect(
    splitMonthRevenue([
      { type: "renewal", amountMinor: 139_900, addonLines: [line] },
      { type: "new_purchase", amountMinor: 100_000 },
      { type: "addon", amountMinor: 24_900 },
    ]),
  ).toEqual({ packageMinor: 200_000, addonMinor: 64_800, totalMinor: 264_800 })
  expect(splitMonthRevenue([])).toEqual({ packageMinor: 0, addonMinor: 0, totalMinor: 0 })
})

test("ek özellik MRR: aylık olduğu gibi, yıllık 12'ye bölünür; multiBranch sayılmaz", () => {
  expect(
    computeAddonMrrMinor([
      { paidAddons: ["vinLookup", "ocrIntake"], billingCycle: "monthly" },
      { paidAddons: ["vinLookup", "multiBranch"], billingCycle: "yearly" },
      { paidAddons: [], billingCycle: "monthly" },
      { paidAddons: ["vinLookup"], billingCycle: null },
    ]),
  ).toBe(39_900 + 24_900 + Math.round(399_000 / 12) + 39_900)
})

test("ek özellik MRR: multiBranch ücretli hak sayısı × birim fiyat (#1087)", () => {
  const one = computeAddonMrrMinor([{ paidAddons: ["multiBranch"], billingCycle: "monthly", paidBranchSlots: 1 }])
  expect(one).toBeGreaterThan(0)
  expect(computeAddonMrrMinor([{ paidAddons: ["multiBranch"], billingCycle: "monthly", paidBranchSlots: 3 }])).toBe(3 * one)
  expect(computeAddonMrrMinor([{ paidAddons: ["multiBranch"], billingCycle: "monthly", paidBranchSlots: 0 }])).toBe(0)
})

const FUTURE = new Date("2099-01-01T00:00:00.000Z")
const PAST = new Date("2020-01-01T00:00:00.000Z")

function cancel(key: AddonCancellationEntry["key"], quantity = 1, effectiveAt = FUTURE) {
  return { key, quantity, effectiveAt, requestedAt: PAST, requestedByUserId: null }
}

type Row = Parameters<typeof computeAddonMrrAfterCancellationsMinor>[0][number]

function row(over: Partial<Row> = {}): Row {
  return {
    paidAddons: ["vinLookup", "ocrIntake"],
    billingCycle: "monthly",
    paidBranchSlots: 0,
    addons: ["vinLookup", "ocrIntake"],
    extraBranchSlots: 0,
    addonCancellations: null,
    ...over,
  }
}

test("iptal sonrası ek özellik MRR: bekleyen iptal yoksa gerçekleşen MRR'a eşit (#1177)", () => {
  const rows = [
    row(),
    row({ billingCycle: "yearly", paidAddons: ["vinLookup"] }),
    row({ paidAddons: ["multiBranch"], addons: ["multiBranch"], paidBranchSlots: 2, extraBranchSlots: 3 }),
  ]
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(computeAddonMrrMinor(rows))
  const empty = rows.map((r) => ({ ...r, addonCancellations: [] }))
  expect(computeAddonMrrAfterCancellationsMinor(empty)).toBe(computeAddonMrrMinor(rows))
})

test("iptal sonrası ek özellik MRR: aylık lisans iptali düşülür, gerçekleşen değişmez (#1177)", () => {
  const rows = [row({ addonCancellations: serializeAddonCancellations([cancel("vinLookup")]) })]
  expect(computeAddonMrrMinor(rows)).toBe(39_900 + 24_900)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(24_900)
})

test("iptal sonrası ek özellik MRR: yıllık iptal aylık eşdeğeriyle düşülür (#1177)", () => {
  const rows = [row({ billingCycle: "yearly", addonCancellations: serializeAddonCancellations([cancel("vinLookup")]) })]
  const realized = computeAddonMrrMinor(rows)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(realized - Math.round(399_000 / 12))
})

test("iptal sonrası ek özellik MRR: ek şube iptali ücretli hakka çekilir (#1177)", () => {
  const unit = computeAddonMrrMinor([{ paidAddons: [], billingCycle: "monthly", paidBranchSlots: 1 }])
  const branch = (paidBranchSlots: number, quantity: number) =>
    row({
      paidAddons: ["multiBranch"],
      addons: ["multiBranch"],
      paidBranchSlots,
      extraBranchSlots: 3,
      addonCancellations: serializeAddonCancellations([cancel("multiBranch", quantity)]),
    })
  expect(computeAddonMrrAfterCancellationsMinor([branch(3, 2)])).toBe(unit)
  expect(computeAddonMrrAfterCancellationsMinor([branch(2, 5)])).toBe(0)
})

test("iptal sonrası ek özellik MRR: multiBranch açık değilse ek şube iptali düşülmez (#1177)", () => {
  const rows = [
    row({
      paidAddons: [],
      addons: [],
      paidBranchSlots: 2,
      extraBranchSlots: 2,
      addonCancellations: serializeAddonCancellations([cancel("multiBranch", 2)]),
    }),
  ]
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(computeAddonMrrMinor(rows))
})

test("iptal sonrası ek özellik MRR: satın alınmamış anahtarın girdisi etkisizdir (#1177)", () => {
  const rows = [row({ paidAddons: ["ocrIntake"], addonCancellations: serializeAddonCancellations([cancel("vinLookup")]) })]
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(24_900)
})

test("iptal sonrası ek özellik MRR: bozuk Json yok sayılır (#1177)", () => {
  for (const addonCancellations of ["x", [{}], {}]) {
    const rows = [row({ addonCancellations })]
    expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(computeAddonMrrMinor(rows))
  }
})

test("iptal sonrası ek özellik MRR: vadesi geçmiş ama uygulanmamış girdi de düşülür (#1177)", () => {
  const rows = [
    row({
      addonCancellations: [
        { key: "ocrIntake", quantity: 1, effectiveAt: PAST.toISOString(), requestedAt: PAST.toISOString(), requestedByUserId: null },
      ],
    }),
  ]
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(39_900)
})
