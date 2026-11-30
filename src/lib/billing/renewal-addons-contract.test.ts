import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("paket siparişi toplamı = paket + ek özellik kalemleri; KDV snapshot'ı toplamdan (#1049)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  expect(src).toContain("priceRenewalAddonLines(")
  expect(src).toContain("const amountMinor = packageAmountMinor + addonAmountMinor")
  expect(src).toContain("createBillingTaxSnapshot(amountMinor)")
  expect(src).toContain("addonLines.length > 0")
  expect(src.indexOf("createBillingTaxSnapshot(amountMinor)")).toBeGreaterThan(
    src.indexOf("const amountMinor = packageAmountMinor + addonAmountMinor"),
  )
})

test("referans indirimi ve yükseltme kredisi yalnız paket tutarında kalır (#1049)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  const pkg = src.slice(src.indexOf("const packageAmountMinor"), src.indexOf("const addonLines"))
  expect(pkg).toContain("computeUpgradeAmountMinor(")
  expect(pkg).toContain("discountedAmountMinor")
  expect(pkg).not.toContain("addonLines")
})

test("yalnız hesap atölyesi sipariş açar; şube reddedilir (#1049, #1050)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  expect(src).toContain("!billingAccount.isAccountWorkshop")
  expect(src.indexOf("!billingAccount.isAccountWorkshop")).toBeLessThan(src.indexOf("duplicatePending"))
  expect(read("src/lib/billing/account-context.ts")).toContain("account.isAccountWorkshop ? effectiveRenewalAddonInputs(workshop)")
})

test("yenileme kalemleri süzülmüş anahtarlardan gelir; sunucu ve istemci aynı yardımcıyı kullanır (#1049)", () => {
  for (const path of [
    "src/app/(app)/billing/actions.ts",
    "src/lib/billing/account-context.ts",
    "src/app/checkout/page.tsx",
  ]) {
    const src = read(path)
    expect(src).toContain("effectiveRenewalAddonInputs(")
    expect(src).not.toContain("effectivePaidAddonKeys(")
  }
})

test("ilk satın almada seçilen ek özellikler fiyatlanmadan önce sunucuda doğrulanır (#1053)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  const evalAt = src.indexOf("evaluatePackageAddonSelection(")
  expect(evalAt).toBeGreaterThan(-1)
  expect(evalAt).toBeLessThan(src.indexOf("priceRenewalAddonLines("))
  expect(evalAt).toBeGreaterThan(src.indexOf("duplicatePending"))
  // Kalem anahtarları saf yardımcıdan gelir (davranış: addon-pricing.test.ts).
  const composeAt = src.indexOf("packageOrderAddonKeys(renewalAtPricing.keys, selection.keys)")
  expect(composeAt).toBeGreaterThan(evalAt)
  expect(composeAt).toBeGreaterThan(src.indexOf("priceRenewalAddonLines("))
  // Tutar istemciden gelmez: şema yalnız anahtar taşır.
  expect(read("src/lib/validations/billing.ts")).toContain(".array(z.enum(ADDON_ORDER_KEYS))")
})

// Davranış testleri: activate.test.ts (kalemler + hakediş tabanı), apply-addons.test.ts (kilit sırası).
test("admin ek özellik yazımı tek interaktif transaction'da yapılır (#1049)", () => {
  expect(read("src/app/admin/actions.ts")).toContain("applyAdminAddonsTx(")
  expect(read("scripts/workshop-admin.ts")).toContain("applyAdminAddonsTx(")
})

test("yenileme tutarı ücretli hak sayısından gelir; sunucu ve istemci aynı yardımcıyı kullanır (#1087)", () => {
  for (const path of [
    "src/app/(app)/billing/actions.ts",
    "src/lib/billing/account-context.ts",
    "src/app/checkout/page.tsx",
  ]) {
    const src = read(path)
    expect(src).toContain("effectiveRenewalAddonInputs(")
    expect(src).not.toContain("effectivePaidBranchSlots(")
  }
})

test("ek özellik siparişi uygunluğa adet ve ek şube hakkını geçirir (#1087)", () => {
  const src = read("src/app/(app)/billing/addon-actions.ts")
  const call = src.slice(src.indexOf("evaluateAddonOrderEligibility({"))
  const block = call.slice(0, call.indexOf("})\n  if (!eligibility.ok"))
  expect(block).toContain("extraBranchSlots: workshop.extraBranchSlots")
  expect(block).toContain("quantity: item.quantity")
})

test("ilk satın almada ek şube adedi fiyatlanmadan önce doğrulanır ve siparişe işaretlenir (#1121)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  const evalAt = src.indexOf("evaluateFirstPurchaseBranchSlots(")
  expect(evalAt).toBeGreaterThan(-1)
  expect(evalAt).toBeLessThan(src.indexOf("priceRenewalAddonLines("))
  expect(evalAt).toBeGreaterThan(src.indexOf("duplicatePending"))
  // Tek `multiBranch` kalemi: yenilenen ücretli hak + eklenen hak.
  expect(src).toContain("paidBranchSlots: renewalAtPricing.paidBranchSlots + branchSelection.added")
  // Aktivasyonun okuduğu işaret sipariş anında yazılır.
  const snapshot = src.slice(src.indexOf("const billingSnapshot = {"), src.indexOf("for (let attempt"))
  expect(snapshot).toContain("addedBranchSlots: branchSelection.added")
  // Kilit altında ücretli hak ve tavan yeniden doğrulanır.
  const lock = src.indexOf("FOR UPDATE`")
  const recheck = src.indexOf("freshRenewal.paidBranchSlots !== renewalAtPricing.paidBranchSlots")
  expect(recheck).toBeGreaterThan(lock)
  expect(src.indexOf("tx.billingOrder.create(")).toBeGreaterThan(recheck)
  // İstemciden yalnız adet gelir.
  expect(read("src/lib/validations/billing.ts")).toContain("branchSlots: z")
  // Aktivasyon işareti okur ve hak eklemesini talep (claim) ile aynı işlemde yapar.
  const activate = read("src/lib/billing/activate.ts")
  expect(activate).toContain("getOrderAddedBranchSlots(order.billingSnapshot)")
  expect(activate).toContain("branchSlotsDelta: addedBranchSlots")
  expect(activate.indexOf("branchSlotsDelta: addedBranchSlots")).toBeGreaterThan(activate.indexOf("ALREADY_PROCESSED"))
})

test("admin ek özellik MRR'ı yenilemenin girdilerinden okur; elle süzgeç yok (#1181)", () => {
  const split = read("src/lib/billing/revenue-split.ts")
  expect(split).toContain("currentRenewalAddonInputs(")
  expect(split).toContain("effectiveRenewalAddonInputs(")
  expect(split).not.toContain("isAddonOrderKey")
  expect(split).not.toContain("w.paidBranchSlots")
  // Eşliği tutan davranış testi revenue-split.test.ts'te bu ifadeyi birebir taklit eder.
  const actions = read("src/app/(app)/billing/actions.ts")
  expect(actions).toContain("effectiveRenewalAddonInputs(workshop)")
})
