import { expect, test } from "bun:test"
import { execSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("şube oluşturma hesap satırını kilitler ve hakkı transaction içinde sayar (#1050)", () => {
  const src = read("src/app/api/branches/route.ts")
  expect(src).toContain("FOR UPDATE")
  expect(src).toContain("evaluateBranchSlots(")
  expect(src).toContain("BranchSlotsExhaustedError")
  expect(src).toContain("code: error.code, resumable: error.resumable }")
  expect(src).toContain("{ status: 409 }")
  expect(src.indexOf("FOR UPDATE")).toBeLessThan(src.indexOf("evaluateBranchSlots("))
  // Slot kontrolünde kullanılan sayım kilitten SONRA okunur (kilit öncesi okuma yarış üretir).
  expect(src).toContain("tx.workshop.count(")
  expect(src.indexOf("FOR UPDATE")).toBeLessThan(src.indexOf("tx.workshop.count("))
  expect(src.indexOf("tx.workshop.count(")).toBeLessThan(src.indexOf("evaluateBranchSlots("))
  expect(src).not.toContain("workshopIds.length")
  // #1122: dönem sonunda kapanacak ücretli haklarla yeni şube açılmaz.
  expect(src).toContain("pendingCancelledSlots: pendingBranchSlotCancellation(account)")
  expect(src.indexOf("evaluateBranchSlots(")).toBeLessThan(src.indexOf("tx.workshop.create("))
  // Plan alanları kaynak atölyeden değil hesap atölyesinden devralınır.
  expect(src).not.toMatch(/:\s*source\.(planTier|subscriptionStatus|currentPeriodEnd|addons)/)
})

test("ilk şubede kuruluş işlem içinde, hesap kilidinden önce kilitli oluşturulur (#1095)", () => {
  const src = read("src/app/api/branches/route.ts")
  expect(src).toContain("ensureWorkshopOrganizationTx(")
  const ensureAt = src.indexOf("ensureWorkshopOrganizationTx(tx")
  expect(ensureAt).toBeGreaterThan(src.indexOf("prisma.$transaction("))
  expect(ensureAt).toBeLessThan(src.indexOf("resolveBillingAccount("))
  expect(ensureAt).toBeLessThan(src.indexOf("tx.workshop.count("))
  // İşlem dışı okunan bayat kuruluş değeri yeniden kullanılamaz.
  expect(src).not.toContain("source.organizationId")
  expect(read("src/lib/membership.ts")).not.toContain("organization.create(")
})

test("şubeden paket siparişi açılamaz (#1050)", () => {
  const src = read("src/app/(app)/billing/actions.ts")
  expect(src).toContain("Paket ana şubeden yönetilir.")
})

test("paket/dönem yazan her yol şubelere yayar (#1050)", () => {
  expect(read("src/lib/billing/activate.ts")).toContain("syncBranchPlanIfAccountTx(")
  const admin = read("src/app/admin/actions.ts")
  expect(admin.match(/syncBranchPlanIfAccountTx\(/g)?.length).toBeGreaterThanOrEqual(2)
  const cli = read("scripts/workshop-admin.ts")
  expect(cli.match(/syncBranchPlanIfAccountTx\(/g)?.length).toBeGreaterThanOrEqual(2)
})

test("admin ek şube hakkı yetki kapısı, kilit ve audit içerir (#1050)", () => {
  const src = read("src/app/admin/actions.ts")
  const body = src.slice(src.indexOf("export async function setWorkshopBranchSlots"))
  const end = body.indexOf("\n}\n")
  const fn = body.slice(0, end)
  expect(fn).toContain('requireAdminCapability("manageWorkshops")')
  expect(fn).toContain("branchSlotsSchema.safeParse")
  expect(fn).toContain("lockAccountThenBranchesTx(")
  expect(fn).toContain("clampPaidBranchSlots(")
  expect(fn).toContain('"admin_branch_slots_set"')
})

test("şube satırı yalnız bilinen yerlerde oluşturulur (#1050)", () => {
  const out = execSync(`grep -rlE "workshop\\.create\\(" src prisma scripts || true`, { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !f.endsWith(".test.ts"))
    .sort()
  expect(out).toEqual([
    "prisma/seed.ts",
    "src/app/api/auth/register/route.ts",
    "src/app/api/branches/route.ts",
    "src/app/api/checkout/route.ts",
  ])
})

test("multiBranch uygulama içinden satılır (#1087)", () => {
  const src = read("src/lib/plans-catalog.ts")
  const item = src.slice(src.indexOf('key: "multiBranch"'))
  expect(item.slice(0, item.indexOf("},"))).toContain("purchasable: true")
})

test("bekleyen ek şube iptalinde satın alma yerine Paketler'e yönlendirilir (#1175)", () => {
  const route = read("src/app/api/branches/route.ts")
  // Ön kontrol bekleyen iptali bilir: "available" dönüp reddedilecek satın almayı önermez.
  expect(route).toContain("pendingCancel: usage.pendingCancel")
  // 409 yanıtı bekleyen iptali taşır (kod `branch_slots_cancel_pending`).
  expect(route).toContain("pendingBranchSlotCancelNotice(")
  // Şubede iptal yönetilemez: bildirim yalnız hesap atölyesinde geçilir, şube eski kodu alır.
  expect(route).toMatch(/isAccountWorkshop\s*\?\s*pendingBranchSlotCancelNotice\(/)
  expect(route).toContain("applying: notice.applying")
  const wizard = read("src/components/branches/create-branch-wizard.tsx")
  expect(wizard).toContain("branch_slots_cancel_pending")
  // Paketler yönlendirmesi #1180'den beri yalnız reddedilen yerinde geri almadan sonra (panel).
  expect(read("src/components/branches/branch-slots-exhausted-panel.tsx")).toContain("addonSectionHref(")
})

test("şube sihirbazı bekleyen ek şube iptalini yerinde geri alır (#1180)", () => {
  const panel = read("src/components/branches/branch-slots-exhausted-panel.tsx")
  expect(panel).toContain("exhaustedPanelActions(")
  expect(panel).toContain("AddonResumeDialog")
  expect(panel).toContain('addonKey="multiBranch"')
  // Hata panelde kalıcı uyarıyla gösterilir; diyalog ikinci (geçici) bildirim basmaz.
  expect(panel).toContain("failureToast={false}")
  expect(panel).toContain("exhaustedNote(slots, resumeError)")
  // Yenilenirken Paketler bağlantısı değil, devre dışı düğme (aria-disabled bağlantı yok).
  expect(panel).not.toContain("aria-disabled")
  expect(panel).toContain("aria-busy={refreshing}")

  const dialog = read("src/components/billing/addon-cancel-dialog.tsx")
  expect(dialog).toContain("export function AddonResumeDialog")
  expect(dialog).toContain("resumeAddon({ key: addonKey })")
  // Diğer çağıranlar için tost varsayılan olarak açık kalır.
  expect(dialog).toContain("failureToast = true")

  const wizard = read("src/components/branches/create-branch-wizard.tsx")
  expect(wizard).toContain("<BranchSlotsExhaustedPanel")
  // Yenileme paneli sökmez: spinner yalnız ilk okumada (preflightDone), yenilemede `refreshing`.
  expect(wizard).toContain("refreshing={refreshing}")
  expect(wizard).toContain("disabled={submitting || refreshing}")
  // Ret iletisi sihirbazda tutulur (panel sökülse de korunur) ve kapanışta sıfırlanır.
  expect(wizard).toContain("resumeError={resumeError}")
  const reset = wizard.slice(wizard.indexOf("function resetAndClose()"))
  expect(reset.slice(0, reset.indexOf("\n  }\n"))).toContain("setResumeError(null)")
  // Başarıda da ret durumunda da ön kontrol yeniden okunur (tek doğruluk kaynağı GET /api/branches).
  const resumed = wizard.slice(wizard.indexOf("function handleResumed()"))
  expect(resumed.slice(0, resumed.indexOf("\n  }\n"))).toContain('refreshPreflight("target")')
  const failed = wizard.slice(wizard.indexOf("function handleResumeFailed("))
  expect(failed.slice(0, failed.indexOf("\n  }\n"))).toContain('refreshPreflight("ifLost")')

  // 409'da sihirbaz sayfadan ayrılmaz: ön kontrolü yeniler, panel yerinde geri almayı sunar.
  // Paketler eylemi yalnız ön kontrol hâlâ hak var dediğinde (GET/POST ayrışması) sunulur.
  const conflictAt = wizard.indexOf('body.code === "branch_slots_cancel_pending"')
  expect(conflictAt).toBeGreaterThan(-1)
  const conflict = wizard.slice(conflictAt, wizard.indexOf('body.code === "branch_slots_exhausted"'))
  expect(conflict).toContain('refreshPreflight("target"')
  expect(conflict).toContain("next && !next.canCreate")
  expect(conflict.indexOf("next && !next.canCreate")).toBeLessThan(conflict.indexOf("router.push(addonSectionHref())"))

  // Yazım yeni bir action değil, mevcut resumeAddon: yetki kapısı ve audit orada.
  const actions = read("src/app/(app)/billing/addon-actions.ts")
  const body = actions.slice(actions.indexOf("export async function resumeAddon"))
  const fn = body.slice(0, body.indexOf("\n}\n"))
  expect(fn).toContain('requireWritableWorkshop("billing.manage")')
  expect(fn).toContain('"billing_addon_cancel_reverted"')
})

test("ön kontrol uygulanan iptali ve bekleyen ödeme engelini taşır (#1193)", () => {
  const route = read("src/app/api/branches/route.ts")
  expect(route).toContain("pendingCancelApplying: usage.pendingCancelNotice?.applying === true")
  // Karar saf fonksiyonlarda (branch-slot-preflight.test.ts); route yalnız çağırır, sorgu ucuz koşullardan sonra koşar.
  expect(route).toContain("resumeBlockedBy(")
  expect(route).toContain("shouldCountPendingOrders(blockGate)")
  expect(route).toContain('actorCan(user, "billing.manage")')
  expect(route).toContain('status: "pending_payment"')
  expect(route).toContain("workshopId: workshop.id")
  const panel = read("src/components/branches/branch-slots-exhausted-panel.tsx")
  expect(panel).toContain('actions.primary === "pendingPayment"')
  expect(panel).toContain("Bekleyen ödemeye git")
  expect(panel).toContain("PENDING_PAYMENT_NOTICE_ID")
  expect(read("src/components/billing/pending-payment-notice.tsx")).toContain("id={PENDING_PAYMENT_NOTICE_ID}")
  // Şube oturumunda da payda aynı: bildirim null, sayı ayrı geçilir.
  expect(route).toContain("pendingBranchSlotCancellation(account),\n            )")
})

test("şube hakkı sayımı üç yüzeyde aynı yardımcıdan gelir (#1193)", () => {
  const wizard = read("src/components/branches/create-branch-wizard.tsx")
  const packages = read("src/components/billing/plan-packages.tsx")
  expect(wizard).toContain("branchSlotCountLabel(")
  expect(packages).toContain("branchSlotCountLabel(")
  expect(wizard).not.toContain("{slots.used} / {slots.limit}")
  expect(packages).not.toContain("slots.limit + pending")
  const lib = read("src/lib/billing/branch-slots.ts")
  expect(lib).toContain("branchSlotRatio({ used, limit")
})
