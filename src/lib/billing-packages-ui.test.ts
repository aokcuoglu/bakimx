import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = process.cwd()
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("paket karşılaştırması masaüstü semantik tablo ve mobil shadcn Tabs kullanır", () => {
  const source = read("src/components/billing/plan-packages.tsx")
  expect(source).toContain("<Table")
  expect(source).toContain('scope="col"')
  expect(source).toContain('scope="row"')
  expect(source).toContain("<Tabs")
  expect(source).toContain("<TabsTrigger")
  expect(source).not.toContain("framer-motion")
})

test("uygulama içi paket CTA etkin billing.manage izninden gelir", () => {
  const page = read("src/app/(app)/settings/plans/page.tsx")
  const context = read("src/lib/billing/account-context.ts")
  const comparison = read("src/components/billing/plan-packages.tsx")
  expect(context).toContain('actorCan(user, "billing.manage")')
  expect(context).toContain('isTechnicianRestrictedRole(user.role)')
  expect(page).toContain("canPurchase={canPurchase}")
  expect(comparison).toContain("Paket değişikliği için yöneticinizle görüşün.")
})

test("eski kota sayfası ve ek kota satın alma rotası kullanıma yönlenir (#827)", () => {
  const redirectPage = read("src/app/(app)/billing/quota/page.tsx")
  expect(redirectPage).toContain('redirect("/settings/billing#kullanim")')
  const purchasePage = read("src/app/(app)/billing/quota/purchase/page.tsx")
  expect(purchasePage).toContain('redirect("/settings/billing#kullanim")')
})

test("faturalandırma kullanımı gerçek hakları ve Lite boş durumunu gösterir", () => {
  const source = read("src/components/billing/billing-usage-panel.tsx")
  expect(source).toContain("Paketinizde bulunmuyor")
  expect(source.toLocaleLowerCase("tr-TR")).not.toContain("depolama yüzdesi")
  expect(source).toContain("plan.includedSeats")
  expect(source).toContain("quota.used")
})

test("koltuk sorgusu yalnız süresi geçmemiş davetleri sayar", () => {
  const source = read("src/lib/rbac.ts")
  expect(source).toContain('status: "pending", expiresAt: { gt: new Date() }')
})

test("paket kartı dönem seçicisi ortak BillingCycleToggle'dır ve yüksekliği ezmez (#846)", () => {
  const source = read("src/components/billing/plan-packages.tsx")
  expect(source).not.toContain("h-7!")
  expect(source).toContain("BillingCycleToggle")
  const toggle = read("src/components/billing/billing-cycle-toggle.tsx")
  expect(toggle).toContain('size="control"')
  expect(toggle).not.toContain("framer-motion")
})

test("ayarlar paket şeridi dönemi belli değilken aylık liste fiyatını gösterir (#846)", () => {
  const source = read("src/components/billing/plan-packages.tsx")
  expect(source).toContain('const stripPriceCycle: BillingCycle = hasCommittedCycle ? stripCycle : "monthly"')
  expect(source).toContain("monthlyEquivalent(currentPkg.tier, stripPriceCycle)")
  expect(source).not.toContain("monthlyEquivalent(currentPkg.tier, stripCycle)")
})

test("ek özellik satırı durumu yalnız ayarlar sayfasından iner (#879)", () => {
  const page = read("src/app/(app)/settings/plans/page.tsx")
  expect(page).toContain("resolveAddonRowViews(workshop, { isAccountWorkshop })")
  expect(page).toContain("addonViews=")
  expect(read("src/app/(site)/fiyatlar/page.tsx")).not.toContain("addonViews")
  expect(read("src/components/billing/plan-locked.tsx")).not.toContain("addonViews")
  const source = read("src/components/billing/plan-packages.tsx")
  expect(source).toContain("renderAction")
  expect(source).toContain('"bg-success/10 text-success-strong"')
  for (const label of ["Etkin", "Denemede açık", "Kısmen etkin"]) expect(source).toContain(label)
})

test("dönemi bitmiş şube hesap aktifken çıkışa atılmaz; plan yönetimi şubede gizlenir (#1096, #1097)", () => {
  const layout = read("src/app/(app)/layout.tsx")
  expect(layout).toContain("getBranchLapse(")
  expect(layout).toContain("branchLapseRedirectTarget(")
  // Kaymış şube hesap aktifken kendiliğinden onarılır (#1108); taklit asla yazmaz.
  expect(layout).toContain("healBranchLapse(")
  expect(layout).toContain("isPlanExpiredLock(plan.lockReason) && !impersonation")
  // Kurulum bekleyen şube de aynı yolu izler (#1109): çıkışa atmak çıkmaz yaratır.
  const onboardingLayout = read("src/app/onboarding/layout.tsx")
  expect(onboardingLayout).toContain("getBranchLapse(")
  expect(onboardingLayout).toContain("branchLapseRedirectTarget(")
  expect(onboardingLayout).toContain("healBranchLapse(")
  expect(read("src/lib/billing/branch-lapse.ts")).toContain("/login?expired=")
  expect(read("src/app/(app)/settings/plans/page.tsx")).toContain("isAccountWorkshop={isAccountWorkshop}")
  expect(read("src/components/billing/billing-plan-manager.tsx")).toContain("planManageable={isAccountWorkshop}")
  // #1110: faturalama sayfası da bayrağı geçirir; şubede bağlantı "Paketi görüntüle" der.
  expect(read("src/app/(app)/settings/billing/page.tsx")).toContain("isAccountWorkshop={isAccountWorkshop}")
  expect(read("src/components/billing/billing-plan-manager.tsx")).toContain("Paketi görüntüle")
  const checkout = read("src/app/checkout/page.tsx")
  expect(checkout).toContain("branchLapsed")
  expect(checkout).toContain("healBranchLapse(")
  expect(checkout).toContain("!user.impersonatorAdminId")
})
