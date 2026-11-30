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

test("admin iptal kaldırma: yetki, doğrulama, hesap kilidi, bekleyen ödeme ve audit (#1174)", () => {
  const fn = fnBody(read("src/app/admin/actions.ts"), "export async function clearWorkshopAddonCancellation")
  expect(fn).toContain('requireAdminCapability("manageWorkshops")')
  expect(fn).toContain("clearAddonCancellationSchema.safeParse")
  expect(fn).toContain('kind: "customer"')
  expect(fn).toContain("resolveBillingAccount(self, tx)")
  expect(fn).toContain("lockAccountThenBranchesTx(")
  expect(fn).toContain("pending_payment")
  // Bekleyen ödeme hesabın TÜM atölyelerinde sayılır; süresi dolmuş sipariş önce serbest bırakılır.
  expect(fn).toContain("workshopId: { in: workshopIds }, status: \"pending_payment\"")
  expect(fn).toContain("releaseExpiredAddonOrders(")
  expect(fn.indexOf("releaseExpiredAddonOrders(")).toBeLessThan(fn.indexOf("prisma.$transaction("))
  expect(fn).toContain('"admin_addon_cancellation_cleared"')
  expect(fn).toContain("auditLog.create")
  expect(fn).toContain("addonCancellationsColumn(")
  // Yetki kapısı her şeyden önce; okuma/yazım hesap kilidinden SONRA.
  expect(fn.indexOf("requireAdminCapability(")).toBeLessThan(fn.indexOf("safeParse"))
  expect(fn.indexOf("lockAccountThenBranchesTx(")).toBeLessThan(fn.indexOf("addonCancellations: true"))
  expect(fn.indexOf("pending_payment")).toBeLessThan(fn.indexOf("tx.workshop.update("))
  expect(fn.indexOf("tx.workshop.update(")).toBeLessThan(fn.indexOf("auditLog.create"))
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
