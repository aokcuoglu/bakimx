import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("paket aktivasyonu ek özellik siparişini ayrı yola devreder (#829)", () => {
  const src = read("src/lib/billing/activate.ts")
  expect(src).toContain('order.type === "addon"')
  expect(src).toContain("activateAddonOrder(order, opts)")
})

test("ek özellik siparişi sunucu fiyatı, hesap ve bekleyen-sipariş kapılarını taşır (#829)", () => {
  const src = read("src/app/(app)/billing/addon-actions.ts")
  expect(src).toContain('requireWritableWorkshop("billing.manage")')
  expect(src).toContain("priceAddonOrder(")
  expect(src).toContain("resolveBillingAccount(")
  expect(src).toContain("evaluateAddonOrderEligibility(")
  expect(src).toContain('status: "pending_payment"')
  expect(src).toContain("billing_addon_order_created")
})

test("paketin önceki siparişi ek özellik siparişlerini saymaz (#829)", () => {
  expect(read("src/app/(app)/billing/actions.ts")).toContain('type: { not: "addon" }')
})

test("TAMI initiate ek özellikte dönemi FOR UPDATE işlemi içinde yeniden denetler (#829)", () => {
  const src = read("src/app/api/payments/tami/initiate/route.ts")
  const lock = src.indexOf("FOR UPDATE")
  const check = src.indexOf("isAddonPeriodOpen(")
  const create = src.indexOf("tx.paymentTransaction.create")
  expect(lock).toBeGreaterThan(-1)
  expect(check).toBeGreaterThan(lock)
  expect(create).toBeGreaterThan(check)
  expect(src).toContain('order.type === "addon"')
})

test("bekleyen sipariş guard'ları dönemi bitmiş ek özellik siparişini önce serbest bırakır (#829)", () => {
  for (const path of ["src/app/(app)/billing/actions.ts", "src/app/(app)/billing/addon-actions.ts"]) {
    const src = read(path)
    const release = src.indexOf("releaseExpiredAddonOrders(pendingScope")
    expect(release).toBeGreaterThan(-1)
    expect(src.indexOf('status: "pending_payment", ...pendingScope')).toBeGreaterThan(release)
  }
  expect(read("src/lib/billing/lifecycle.ts")).toContain("releaseExpiredAddonOrders(")
  expect(read("src/app/checkout/page.tsx")).toContain("isReleasableExpiredAddonOrder(")
})

test("dönem sonu iptal / geri alma: yetki kapısı, şema, satır kilidi, bekleyen sipariş ve denetim (#1052)", () => {
  const src = read("src/app/(app)/billing/addon-actions.ts")
  for (const [fn, schema] of [
    ["cancelAddonAtPeriodEnd", "addonCancelSchema"],
    ["cancelBranchSlotsAtPeriodEnd", "branchSlotCancelSchema"],
    ["resumeAddon", "addonResumeSchema"],
  ] as const) {
    const start = src.indexOf(`export async function ${fn}(`)
    expect(start).toBeGreaterThan(-1)
    const end = src.indexOf("\nexport ", start + 1)
    const body = src.slice(start, end === -1 ? undefined : end)
    expect(body).toContain('requireWritableWorkshop("billing.manage")')
    expect(body).toContain(`${schema}.safeParse(`)
    expect(body).toContain("resolveBillingAccount(workshop)")
    const lock = body.indexOf("lockAccountOfWorkshopTx(tx, workshop.id)")
    expect(lock).toBeGreaterThan(-1)
    expect(body.indexOf('status: "pending_payment"')).toBeGreaterThan(lock)
    expect(body).toContain('revalidatePath("/settings/plans")')
  }
  // #1122: ek şube iptali kullanımı kilit altında sayar; adet istemciden, atölye oturumdan gelir.
  const branch = src.slice(src.indexOf("export async function cancelBranchSlotsAtPeriodEnd("))
  const branchBody = branch.slice(0, branch.indexOf("\nexport ", 10))
  expect(branchBody.indexOf("resolveBillingAccount(row, tx)")).toBeGreaterThan(
    branchBody.indexOf("lockAccountOfWorkshopTx(tx, workshop.id)"),
  )
  expect(branchBody).toContain("evaluateBranchSlotCancelEligibility(")
  expect(branchBody).not.toMatch(/input\.(workshopId|accountId)/)
  expect(src).toContain("billing_addon_cancel_scheduled")
  expect(src).toContain("billing_addon_cancel_reverted")
})

test("vadesi gelmiş iptal faturalama action'larında, aktivasyonda ve cron'da uygulanır (#1052)", () => {
  // Action'lar uygulayıp satırı taze okuyan ortak yardımcıyı kullanır; yardımcı da
  // asıl uygulamayı çağırır (bayat satırla fiyatlama/sahiplik olmasın).
  expect(read("src/lib/billing/apply-addon-cancellations.ts")).toMatch(
    /export async function withDueAddonCancellationsApplied[\s\S]*applyDueAddonCancellations\(/,
  )
  expect(read("src/app/(app)/billing/actions.ts")).toContain("withDueAddonCancellationsApplied(")
  expect(read("src/app/(app)/billing/addon-actions.ts")).toContain("withDueAddonCancellationsApplied(")
  expect(read("src/lib/billing/lifecycle.ts")).toContain("applyDueAddonCancellations(")
  const activate = read("src/lib/billing/activate.ts")
  const apply = activate.indexOf("applyDueAddonCancellationsTx(tx, order.workshopId, now)")
  expect(apply).toBeGreaterThan(-1)
  expect(activate.indexOf("applyAddonEntitlementsTx(")).toBeGreaterThan(apply)
})

test("paket siparişi: vadesi gelmiş iptal fiyatlamadan önce uygulanır, sipariş kilit altında yeniden doğrulanır (#1052)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  const body = src.slice(src.indexOf("export async function createBillingOrder"), src.indexOf("function sameAddonKeys"))
  const refresh = body.indexOf("const workshop = await withDueAddonCancellationsApplied(sessionWorkshop, now)")
  expect(refresh).toBeGreaterThan(-1)
  expect(body.indexOf("priceRenewalAddonLines(")).toBeGreaterThan(refresh)
  // #1053 seçimi de taze satırla doğrulanır: iptal edilip dönemi biten ek özellik yeniden alınabilsin.
  const evaluate = body.indexOf("evaluatePackageAddonSelection({")
  expect(evaluate).toBeGreaterThan(refresh)
  const selection = body.slice(evaluate, body.indexOf("})", evaluate))
  expect(selection).toContain("paidAddons: workshop.paidAddons")
  expect(selection).toContain("addonCancellations: workshop.addonCancellations")
  expect(selection).not.toContain("sessionWorkshop")
  // Fiyatlanan anahtarlar, hesap satırı kilitlendikten sonra taze satırla karşılaştırılır.
  const lock = body.indexOf('FOR UPDATE`')
  expect(lock).toBeGreaterThan(body.indexOf("priceRenewalAddonLines("))
  const recheck = body.indexOf("sameAddonKeys(effectivePaidAddonKeys(fresh), paidAddonKeysAtPricing)")
  expect(recheck).toBeGreaterThan(lock)
  expect(body.indexOf("tx.billingOrder.create(")).toBeGreaterThan(recheck)
})

test("ek şube siparişi bekleyen iptali hesap kilidi altında yeniden denetler (#1122)", () => {
  const src = read("src/app/(app)/billing/addon-actions.ts")
  const body = src.slice(src.indexOf("export async function createAddonOrder("), src.indexOf("export type AddonCancelResult"))
  const tx = body.indexOf("prisma.$transaction(")
  const lock = body.indexOf("lockAccountOfWorkshopTx(tx, workshop.id)", tx)
  expect(lock).toBeGreaterThan(tx)
  const recheck = body.indexOf('reason === "branch_cancel_pending"', lock)
  expect(recheck).toBeGreaterThan(lock)
  expect(body.indexOf("tx.billingOrder.create(")).toBeGreaterThan(recheck)
  expect(body).toContain("extraBranchSlots: workshop.extraBranchSlots")
  expect(body).toContain("quantity: item.quantity")
})
