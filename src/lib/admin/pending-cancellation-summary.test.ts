import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import {
  PENDING_CANCELLATION_ACCOUNT_QUERY,
  listPendingAddonCancellations,
  parsePendingCancellationFilter,
  summarizePendingAddonCancellations,
  type PendingCancellationAccount,
} from "./pending-cancellation-summary"

const NOW = new Date("2026-11-20T09:00:00.000Z")
const e = (key: string, effectiveAt: string, quantity = 1) => ({
  key,
  quantity,
  effectiveAt,
  requestedAt: "2026-11-01T09:00:00.000Z",
  requestedByUserId: null,
})
const account = (cancellations: unknown[], over: Partial<PendingCancellationAccount> = {}): PendingCancellationAccount => ({
  addonCancellations: cancellations,
  paidAddons: ["vinLookup"],
  addons: ["vinLookup", "partsCatalog"],
  extraBranchSlots: 0,
  paidBranchSlots: 0,
  currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
  ...over,
})

test("hesap yoksa sıfır", () => {
  expect(summarizePendingAddonCancellations([], NOW)).toEqual({ entries: 0, accounts: 0, due: 0 })
})

test("planlı ve vadesi geçmiş sayılır, anlamsız (moot) sayılmaz", () => {
  const r = summarizePendingAddonCancellations(
    [
      account([e("vinLookup", "2026-12-01T00:00:00.000Z")]), // planlı
      account([e("vinLookup", "2026-11-10T00:00:00.000Z")]), // vadesi geçmiş
      account([e("vinLookup", "2026-12-01T00:00:00.000Z")], { paidAddons: [], addons: [] }), // moot
      account([e("multiBranch", "2026-12-01T00:00:00.000Z", 2)], { paidBranchSlots: 2, extraBranchSlots: 2, addons: ["multiBranch"], paidAddons: [] }),
    ],
    NOW,
  )
  expect(r).toEqual({ entries: 3, accounts: 3, due: 1 })
})

test("tek hesabın iki geçerli girdisi iki girdi, bir hesap sayılır", () => {
  const r = summarizePendingAddonCancellations(
    [
      account(
        [e("vinLookup", "2026-12-01T00:00:00.000Z"), e("multiBranch", "2026-11-10T00:00:00.000Z", 1)],
        { paidBranchSlots: 1, extraBranchSlots: 1, addons: ["vinLookup", "partsCatalog", "multiBranch"] },
      ),
    ],
    NOW,
  )
  expect(r).toEqual({ entries: 2, accounts: 1, due: 1 })
})

const named = (id: string, name: string, a: PendingCancellationAccount) => ({ ...a, id, name })

test("liste: moot gizlenir, vadesi geçmişli hesap önce, sonra en erken kapanış, sonra ad (#1213)", () => {
  const list = listPendingAddonCancellations(
    [
      named("late", "Z Oto", account([e("vinLookup", "2026-12-20T00:00:00.000Z")])),
      named("moot", "Moot Oto", account([e("vinLookup", "2026-12-01T00:00:00.000Z")], { paidAddons: [], addons: [] })),
      named("soon", "B Oto", account([e("vinLookup", "2026-12-02T00:00:00.000Z")])),
      named("due", "Vadesi Geçmiş", account([e("vinLookup", "2026-11-10T00:00:00.000Z")])),
      named("soon2", "A Oto", account([e("vinLookup", "2026-12-02T00:00:00.000Z")])),
    ],
    NOW,
  )
  expect(list.map((a) => a.id)).toEqual(["due", "soon2", "soon", "late"])
  expect(list[0].rows[0].state).toBe("due")
})

test("liste: 'due' süzgeci yalnız vadesi geçmiş satırları ve onları taşıyan hesapları döndürür", () => {
  const accounts = [
    named("a", "A", account([e("vinLookup", "2026-12-01T00:00:00.000Z")])),
    named(
      "b",
      "B",
      account([e("vinLookup", "2026-12-01T00:00:00.000Z"), e("multiBranch", "2026-11-10T00:00:00.000Z")], {
        paidBranchSlots: 1,
        extraBranchSlots: 1,
        addons: ["vinLookup", "partsCatalog", "multiBranch"],
      }),
    ),
  ]
  const due = listPendingAddonCancellations(accounts, NOW, "due")
  expect(due.map((a) => a.id)).toEqual(["b"])
  expect(due[0].rows.map((r) => r.key)).toEqual(["multiBranch"])
  expect(listPendingAddonCancellations(accounts, NOW, "all").map((a) => a.id)).toEqual(["b", "a"])
})

test("liste ve özet aynı sınıflandırmadan: sayılar eşleşir", () => {
  const accounts = [
    named("a", "A", account([e("vinLookup", "2026-12-01T00:00:00.000Z")])),
    named("b", "B", account([e("vinLookup", "2026-11-10T00:00:00.000Z")])),
    named("c", "C", account([e("vinLookup", "2026-12-01T00:00:00.000Z")], { paidAddons: [], addons: [] })),
  ]
  const summary = summarizePendingAddonCancellations(accounts, NOW)
  const list = listPendingAddonCancellations(accounts, NOW)
  expect(list.length).toBe(summary.accounts)
  expect(list.reduce((n, a) => n + a.rows.length, 0)).toBe(summary.entries)
  expect(listPendingAddonCancellations(accounts, NOW, "due").reduce((n, a) => n + a.rows.length, 0)).toBe(summary.due)
})

test("parsePendingCancellationFilter: yalnız bilinen değer kabul edilir, geri kalanı 'all' (#1213)", () => {
  expect(parsePendingCancellationFilter("due")).toBe("due")
  expect(parsePendingCancellationFilter("all")).toBe("all")
  expect(parsePendingCancellationFilter(undefined)).toBe("all")
  expect(parsePendingCancellationFilter("DUE")).toBe("all")
  expect(parsePendingCancellationFilter("'; drop")).toBe("all")
  expect(parsePendingCancellationFilter(["due", "all"])).toBe("all")
})

test("sorgu hesap atölyesine kısıtlı, süzgeç doğrulanır, kapı ve bağlantı yerinde (#1213)", () => {
  const data = readFileSync(new URL("../../app/admin/data.ts", import.meta.url), "utf8")
  const fn = data.slice(data.indexOf("export async function getPendingCancellationAccounts"))
  expect(fn).toContain("findMany(PENDING_CANCELLATION_ACCOUNT_QUERY)")
  expect(PENDING_CANCELLATION_ACCOUNT_QUERY.where.kind).toBe("customer")
  expect(data.match(/findMany\(PENDING_CANCELLATION_ACCOUNT_QUERY\)/g)?.length).toBe(2)
  const cli = readFileSync(new URL("../../../scripts/workshop-admin.ts", import.meta.url), "utf8")
  expect(cli).toContain("findMany(PENDING_CANCELLATION_ACCOUNT_QUERY)")
  const page = readFileSync(new URL("../../app/admin/billing/cancellations/page.tsx", import.meta.url), "utf8")
  expect(page).toContain("await getAdminContext()")
  expect(page).toContain("parsePendingCancellationFilter((await searchParams).durum)")
  const billing = readFileSync(new URL("../../app/admin/admin-billing.tsx", import.meta.url), "utf8")
  expect(billing).toContain('href="/admin/billing/cancellations"')
})
