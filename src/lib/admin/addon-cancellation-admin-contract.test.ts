import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { clearAddonCancellationSchema } from "@/lib/validations/workshop-addons"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

/** `export async function <name>` / `async function <name>` gövdesi (ilk sütun-0 `}` satırına kadar). */
function fnBody(src: string, signature: string): string {
  const start = src.indexOf(signature)
  expect(start).toBeGreaterThanOrEqual(0)
  const body = src.slice(start)
  return body.slice(0, body.indexOf("\n}\n"))
}

test("admin iptal kaldırma: yetki, doğrulama ve paylaşılan işlem gövdesi (#1174, #1194)", () => {
  const fn = fnBody(read("src/app/admin/actions.ts"), "export async function clearWorkshopAddonCancellation")
  expect(fn).toContain('requireAdminCapability("manageWorkshops")')
  expect(fn).toContain("clearAddonCancellationSchema.safeParse")
  expect(fn).toContain('kind: "customer"')
  expect(fn).toContain("clearAddonCancellationTx(")
  // Süresi dolmuş sipariş işlemden ÖNCE serbest bırakılır; bekleyen ödeme sayımı hesabın TÜM atölyelerindedir.
  expect(fn).toContain("releaseExpiredAddonOrders(")
  expect(fn.indexOf("releaseExpiredAddonOrders(")).toBeLessThan(fn.indexOf("prisma.$transaction("))
  // Yetki kapısı her şeyden önce.
  expect(fn.indexOf("requireAdminCapability(")).toBeLessThan(fn.indexOf("safeParse"))

  const helper = read("src/lib/admin/clear-addon-cancellation.ts")
  expect(helper).toContain("lockAccountThenBranchesTx(")
  expect(helper).toContain('status: "pending_payment"')
  expect(helper).toContain("workshopId: { in: workshopIds }")
  expect(helper).toContain('"admin_addon_cancellation_cleared"')
  expect(helper).toContain("auditLog.create")
  expect(helper).toContain("addonCancellationsColumn(")
  expect(helper).not.toContain("Prisma.DbNull")
  // scripts/ içe aktarabilsin diye yalnız göreli içe aktarır.
  expect(helper).not.toContain('from "@/')
  expect(helper.indexOf("lockAccountThenBranchesTx(")).toBeLessThan(helper.indexOf("addonCancellations: true"))
  expect(helper.indexOf('"pending_payment"')).toBeLessThan(helper.indexOf("tx.workshop.update("))
  expect(helper.indexOf("tx.workshop.update(")).toBeLessThan(helper.indexOf("auditLog.create"))
})

test("admin iptal kaldırma: e-posta işlem tamamlandıktan sonra ve yalnız geçerli satırda gider (#1194)", () => {
  const fn = fnBody(read("src/app/admin/actions.ts"), "export async function clearWorkshopAddonCancellation")
  expect(fn).toContain("notifyAddonCancellationCleared(")
  expect(fn.indexOf("$transaction(")).toBeLessThan(fn.indexOf("notifyAddonCancellationCleared("))
  expect(fn).toContain('result.row.state === "moot"')
  expect(fn.indexOf('result.row.state === "moot"')).toBeLessThan(fn.indexOf("notifyAddonCancellationCleared("))
  // E-posta işlemin İÇİNDE gönderilmez (uzun işlem + geri alınabilir yazım).
  expect(read("src/lib/admin/clear-addon-cancellation.ts")).not.toContain("sendSystemEmail")
  const notice = read("src/lib/admin/addon-cancellation-notice.ts")
  expect(notice).toContain('audience: "workshop"')
  expect(notice).toContain('"addon_cancellation_cleared"')
})

test("CLI iptal kaldırma aynı işlem gövdesini kullanır, e-posta göndermez (#1194)", () => {
  const cli = read("scripts/workshop-admin.ts")
  const fn = fnBody(cli, "async function clearCancellation")
  expect(fn).toContain("clearAddonCancellationTx(")
  expect(fn).toContain('source: "cli"')
  expect(fn).toContain("actorUserId: null")
  expect(fn).toContain("!args.apply")
  expect(fn).not.toContain("sendSystemEmail")
  expect(fn).not.toContain("notifyAddonCancellationCleared")
  expect(fn).toContain("bildirim gönderilmedi")
})

test("admin ek şube hakkı düşürünce bekleyen ek şube iptali kırpılır (action + CLI, #1174)", () => {
  const action = fnBody(read("src/app/admin/actions.ts"), "export async function setWorkshopBranchSlots")
  expect(action).toContain("pruneBranchSlotCancellation(")
  expect(action).toContain("!prune.changed")
  expect(action).toContain("branchSlotCancellation:")
  expect(action.indexOf("clampPaidBranchSlots(")).toBeLessThan(action.indexOf("pruneBranchSlotCancellation("))

  const cli = fnBody(read("scripts/workshop-admin.ts"), "async function setBranchSlots")
  // Kuru çalıştırma kırpmayı önizler; asıl yazım kilit altında yeniden hesaplar.
  const dryRun = cli.slice(0, cli.indexOf("prisma.$transaction("))
  expect(dryRun).toContain("if (!apply)")
  expect(dryRun).toContain("pruneBranchSlotCancellation(")
  expect(cli.indexOf("lockAccountThenBranchesTx(")).toBeLessThan(cli.lastIndexOf("pruneBranchSlotCancellation("))
  expect(cli.lastIndexOf("pruneBranchSlotCancellation(")).toBeGreaterThan(cli.indexOf("prisma.$transaction("))
  expect(cli).toContain("addonCancellationsColumn(")
  expect(cli).not.toContain("Prisma.DbNull")
})

test("admin ek özellik yazımı anlamsız iptalleri tek hesap yazımında temizler (#1174)", () => {
  const src = read("src/lib/admin/apply-addons.ts")
  expect(src).toContain("pruneMootAddonCancellations(")
  expect(src).toContain("cancellationsPruned")
  expect(src).toContain("addonCancellationsColumn(")
  expect(src).not.toContain("Prisma.DbNull")
  expect(src).not.toContain("@/")
})

test("admin atölye sayfası satırları kurar, bileşen AlertDialog ile kaldırır (#1174)", () => {
  expect(read("src/app/admin/workshops/[id]/page.tsx")).toContain("buildAdminAddonCancellationRows(")
  const component = read("src/app/admin/workshop-addon-cancellations.tsx")
  expect(component).toContain("AlertDialog")
  expect(component).toContain("clearWorkshopAddonCancellation(")
  // Satır düğmesi ek özelliği değil iptali kaldırır; satır adını erişilebilir adda taşır.
  expect(component).toContain("aria-label={`${row.name} iptalini kaldır`}")
  expect(component).not.toMatch(/>\s*Kaldır\s*</)
  // scripts/ içe aktarabilsin diye saf modül yalnız göreli içe aktarır.
  expect(read("src/lib/billing/admin-addon-cancellations.ts")).not.toContain('from "@/')
})

test("kaldırma şeması yalnız iptal anahtarlarını kabul eder (#1174)", () => {
  expect(clearAddonCancellationSchema.safeParse("foo").success).toBe(false)
  expect(clearAddonCancellationSchema.safeParse("multiBranch").success).toBe(true)
  expect(clearAddonCancellationSchema.safeParse("vinLookup").success).toBe(true)
  expect(clearAddonCancellationSchema.safeParse(undefined).success).toBe(false)
})
