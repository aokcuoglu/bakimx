import { expect, test } from "bun:test"
import { serializeAddonCancellations, type AddonCancellationEntry } from "@/lib/billing/addon-cancellation"
import {
  effectivePaidAddonKeys,
  getAddonPriceMinor,
  packageOrderAddonKeys,
  priceRenewalAddonLines,
} from "@/lib/billing/addon-pricing"
import { effectivePaidBranchSlots } from "@/lib/billing/branch-slots"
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
    addons: ["vinLookup", "partsCatalog", "ocrIntake"],
    extraBranchSlots: 0,
    addonCancellations: null,
    ...over,
  }
}

const UNIT = getAddonPriceMinor("multiBranch", "monthly")
const BRANCH = ["multiBranch"]

test("ek özellik MRR: aylık olduğu gibi, yıllık 12'ye bölünür; multiBranch anahtarı tek başına sayılmaz", () => {
  expect(
    computeAddonMrrMinor([
      row(),
      row({ paidAddons: ["vinLookup", "multiBranch"], billingCycle: "yearly" }),
      row({ paidAddons: [] }),
      row({ paidAddons: ["vinLookup"], billingCycle: null }),
    ]),
  ).toBe(39_900 + 24_900 + Math.round(399_000 / 12) + 39_900)
})

test("ek özellik MRR: multiBranch ücretli hak sayısı × birim fiyat (#1087)", () => {
  const branch = (paidBranchSlots: number) =>
    row({ paidAddons: BRANCH, addons: BRANCH, paidBranchSlots, extraBranchSlots: 3 })
  expect(UNIT).toBeGreaterThan(0)
  expect(computeAddonMrrMinor([branch(1)])).toBe(UNIT)
  expect(computeAddonMrrMinor([branch(3)])).toBe(3 * UNIT)
  expect(computeAddonMrrMinor([branch(0)])).toBe(0)
})

test("iptal sonrası ek özellik MRR: bekleyen iptal yoksa gerçekleşen MRR'a eşit (#1177)", () => {
  const rows = [
    row(),
    row({ billingCycle: "yearly", paidAddons: ["vinLookup"] }),
    row({ paidAddons: BRANCH, addons: BRANCH, paidBranchSlots: 2, extraBranchSlots: 3 }),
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
  const branch = (paidBranchSlots: number, quantity: number) =>
    row({
      paidAddons: BRANCH,
      addons: BRANCH,
      paidBranchSlots,
      extraBranchSlots: 3,
      addonCancellations: serializeAddonCancellations([cancel("multiBranch", quantity)]),
    })
  expect(computeAddonMrrAfterCancellationsMinor([branch(3, 2)])).toBe(UNIT)
  expect(computeAddonMrrAfterCancellationsMinor([branch(2, 5)])).toBe(0)
})

test("ek özellik MRR: multiBranch açık değilse ücretli hak ikisinde de sayılmaz (#1181)", () => {
  const rows = [
    row({
      paidAddons: [],
      addons: [],
      paidBranchSlots: 2,
      extraBranchSlots: 2,
      addonCancellations: serializeAddonCancellations([cancel("multiBranch", 2)]),
    }),
  ]
  expect(computeAddonMrrMinor(rows)).toBe(0)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(0)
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

test("ek özellik MRR: partsCatalog kapalıysa vinLookup ikisinde de sayılmaz (#1181)", () => {
  const rows = [row({ addons: ["vinLookup", "ocrIntake"] })]
  expect(computeAddonMrrMinor(rows)).toBe(24_900)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(24_900)
})

test("ek özellik MRR: ücretli hak limite çekilir (#1181)", () => {
  const rows = [row({ paidAddons: BRANCH, addons: BRANCH, paidBranchSlots: 3, extraBranchSlots: 1 })]
  expect(computeAddonMrrMinor(rows)).toBe(UNIT)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(UNIT)
})

test("ek özellik MRR: özelliği kapatılmış lisans 0 (#1181)", () => {
  const rows = [row({ paidAddons: ["ocrIntake"], addons: ["vinLookup", "partsCatalog"] })]
  expect(computeAddonMrrMinor(rows)).toBe(0)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(0)
})

test("ek özellik MRR: süzgeçte zaten düşen anahtarın iptali hayali fark üretmez (#1181)", () => {
  const rows = [
    row({
      paidAddons: ["vinLookup", "ocrIntake"],
      addons: ["ocrIntake"],
      addonCancellations: serializeAddonCancellations([cancel("vinLookup")]),
    }),
  ]
  expect(computeAddonMrrMinor(rows)).toBe(24_900)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(24_900)
})

test("ek özellik MRR: limit + ek şube iptali birlikte (#1181)", () => {
  const rows = [
    row({
      paidAddons: BRANCH,
      addons: BRANCH,
      paidBranchSlots: 3,
      extraBranchSlots: 2,
      addonCancellations: serializeAddonCancellations([cancel("multiBranch", 1)]),
    }),
  ]
  expect(computeAddonMrrMinor(rows)).toBe(2 * UNIT)
  expect(computeAddonMrrAfterCancellationsMinor(rows)).toBe(UNIT)
})

/**
 * Yenileme siparişinin ek özellik tutarı, `src/app/(app)/billing/actions.ts`teki
 * ifadeyle birebir (bu siparişte yeni seçim ve eklenen hak yok), aylık eşdeğer.
 */
function renewalMonthlyMinor(w: Row): number {
  const cycle = w.billingCycle ?? "monthly"
  const minor = priceRenewalAddonLines({
    keys: packageOrderAddonKeys(effectivePaidAddonKeys(w), []),
    cycle,
    paidBranchSlots: effectivePaidBranchSlots(w) + 0,
  }).reduce((sum, l) => sum + l.amountMinor, 0)
  return cycle === "yearly" ? Math.round(minor / 12) : minor
}

const ALL = ["vinLookup", "partsCatalog", "ocrIntake", "multiBranch"]
const PARITY_ROWS: Row[] = [
  row(),
  row({ billingCycle: "yearly" }),
  row({ billingCycle: null, addons: ["vinLookup", "ocrIntake"] }),
  row({ paidAddons: ["vinLookup", "ocrIntake", "multiBranch"], addons: ALL, paidBranchSlots: 2, extraBranchSlots: 2 }),
  row({
    billingCycle: "yearly",
    paidAddons: ["vinLookup", "multiBranch"],
    addons: ALL,
    paidBranchSlots: 4,
    extraBranchSlots: 2,
    addonCancellations: serializeAddonCancellations([cancel("vinLookup"), cancel("multiBranch", 1)]),
  }),
  row({ paidAddons: BRANCH, addons: [], paidBranchSlots: 3, extraBranchSlots: 3 }),
  row({
    billingCycle: null,
    paidAddons: ["ocrIntake", "multiBranch"],
    addons: ["ocrIntake", "multiBranch"],
    paidBranchSlots: 3,
    extraBranchSlots: 1,
    addonCancellations: serializeAddonCancellations([cancel("ocrIntake"), cancel("multiBranch", 5)]),
  }),
  row({ addons: ["ocrIntake"], addonCancellations: serializeAddonCancellations([cancel("vinLookup")]) }),
  row({
    billingCycle: "yearly",
    paidAddons: ["vinLookup", "ocrIntake", "bogus"],
    addonCancellations: serializeAddonCancellations([cancel("ocrIntake", 1, PAST)]),
  }),
  row({ paidAddons: ["multiBranch"], addons: ["multiBranch"], paidBranchSlots: 0, extraBranchSlots: 2, addonCancellations: "x" }),
]

test("eşlik: iptaller sonrası MRR = yenilemede tahsil edilecek tutarın aylık eşdeğeri (#1181)", () => {
  for (const w of PARITY_ROWS) {
    expect(computeAddonMrrAfterCancellationsMinor([w])).toBe(renewalMonthlyMinor(w))
  }
})

test("eşlik: gerçekleşen MRR = iptal girdisi yokken yenilemenin aylık eşdeğeri (#1181)", () => {
  for (const w of PARITY_ROWS) {
    expect(computeAddonMrrMinor([w])).toBe(renewalMonthlyMinor({ ...w, addonCancellations: null }))
  }
})

test("eşlik: toplam, satır başı değerlerin toplamıdır (#1181)", () => {
  const sum = (f: (rows: Row[]) => number) => PARITY_ROWS.reduce((acc, w) => acc + f([w]), 0)
  expect(computeAddonMrrMinor(PARITY_ROWS)).toBe(sum(computeAddonMrrMinor))
  expect(computeAddonMrrAfterCancellationsMinor(PARITY_ROWS)).toBe(sum(computeAddonMrrAfterCancellationsMinor))
  // Matris gerçekten iptal farkı içerir: iki değer eşit olsaydı eşlik testi boş geçerdi.
  expect(computeAddonMrrAfterCancellationsMinor(PARITY_ROWS)).toBeLessThan(computeAddonMrrMinor(PARITY_ROWS))
})
