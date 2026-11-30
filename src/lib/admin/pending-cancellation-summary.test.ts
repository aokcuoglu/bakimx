import { expect, test } from "bun:test"
import { summarizePendingAddonCancellations, type PendingCancellationAccount } from "./pending-cancellation-summary"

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
