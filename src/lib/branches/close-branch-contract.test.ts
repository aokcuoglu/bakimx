import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("şube kapatma action'ı sahip + yazma kapısı + taklit reddiyle korunur (#1176)", () => {
  const src = read("src/app/(app)/settings/plans/actions.ts")
  expect(src.startsWith('"use server"')).toBe(true)
  expect(src).toContain('requireWritableWorkshop("settings.manage")')
  // Ek şube hakkı iptal edilmiş hesap da şubesini kapatabilmeli: özellik kapısı yok.
  expect(src).not.toContain("requireWritableFeatureWorkshop")
  expect(src).toContain("impersonatorAdminId")
  expect(src).toContain('"owner"')
  expect(src).toContain("closeBranchSchema.safeParse(")
  expect(src).toContain("prisma.$transaction(")
})

test("closeBranchTx kilitten SONRA sayar ve yazar; denetim kaydı aynı işlemde (#1176)", () => {
  const full = read("src/lib/branches/close-branch-db.ts")
  const src = full.slice(full.indexOf("export async function closeBranchTx("))
  expect(src.length).toBeLessThan(full.length)
  const lock = src.indexOf("lockAccountThenBranchesTx(")
  expect(lock).toBeGreaterThan(-1)
  expect(lock).toBeLessThan(src.indexOf("countBranchCloseState("))
  expect(lock).toBeLessThan(src.indexOf("closedAt:"))
  expect(lock).toBeLessThan(src.indexOf("data: { closedAt: now }"))
  expect(src).toContain("tx.auditLog.create(")
  expect(src).toContain('action: "branch_closed"')
  expect(src).not.toContain("AuditLogAction(")
  expect(full).not.toContain('from "@/lib/audit"')
  expect(src).toContain("tx.workshopMembership.updateMany(")
  expect(src).toContain('data: { status: "revoked" }')
  // Kayıt silinmez — kapatma yumuşaktır.
  expect(src).not.toMatch(/\.(delete|deleteMany)\(/)
})

test("kullanılan şube hakkı yalnız açık şubelerden sayılır (#1176)", () => {
  const account = read("src/lib/billing/account-resolve.ts")
  expect(account).toContain("closedAt: true")
  expect(account).toContain("openWorkshopIds: rows.filter((r) => r.closedAt == null).map((r) => r.id)")

  for (const path of [
    "src/lib/billing/branch-slot-usage.ts",
    "src/app/(app)/billing/addon-actions.ts",
    "src/lib/billing/apply-addon-cancellations.ts",
    "src/app/admin/workshops/[id]/page.tsx",
  ]) {
    const src = read(path)
    expect(src).toContain("openWorkshopIds.length")
    expect(src).not.toContain("workshopIds.length")
  }

  const route = read("src/app/api/branches/route.ts")
  const count = route.slice(route.indexOf("tx.workshop.count("))
  expect(count.slice(0, count.indexOf("})"))).toContain("closedAt: null")
})

test("kapatılmış şube hatırlatma ve paket uyarısı almaz, oturum açamaz (#1176)", () => {
  expect(read("src/lib/communications/scheduler.ts")).toContain("closedAt: null")
  const lifecycle = read("src/lib/billing/lifecycle.ts")
  for (const fn of ["sweepTrialWarnings", "sweepSubscriptionWarnings"]) {
    const body = lifecycle.slice(lifecycle.indexOf(`export async function ${fn}(`))
    expect(body.slice(0, body.indexOf("select:"))).toContain("closedAt: null")
  }
  expect(read("src/lib/auth.ts")).toContain("assertBranchOpen(workshop)")
  expect(read("src/app/(app)/data.ts")).toContain("if (workshop?.closedAt)")
})

test("kapatma penceresi 'Çoklu şube' bağlantısını yalnız kapatma sonrası iptal mümkünse verir (#1193)", () => {
  const page = read("src/app/(app)/settings/plans/page.tsx")
  // Karar saf `slotCancelAfterClose`ta (branch-slots.test.ts); sayfa yalnız çağırır.
  expect(page).toContain("slotCancelAfterClose({")
  expect(page).toContain("hasPendingOrder: !!pendingOrder")
  expect(page).toContain("slotCancelAfterClose={canCancelSlotAfterClose}")
  const section = read("src/components/billing/branch-close-section.tsx")
  expect(section).toContain("slotCancelAfterClose")
  expect(section).toContain('addonRowId("multiBranch")')
  // Odak/kaydırma kapanıştan sonra, hash gezinmesinin kaydırma kilidiyle yarışına bırakılmaz; bekleyenken bağlantı kapatmaz.
  expect(section).toContain("focusSlotRowOnClose")
  expect(section).toContain('behavior: "instant"')
  expect(section).toContain("if (pending) return")
})

test("açık GetirBakım / depo siparişi yalnız uyarıdır, kapatmayı engellemez (#1200)", () => {
  const full = read("src/lib/branches/close-branch-db.ts")
  const start = full.indexOf("evaluateBranchCloseEligibility({")
  expect(start).toBeGreaterThan(-1)
  const call = full.slice(start, full.indexOf("})", start))
  expect(call).not.toContain("openProcurementOrders")
  expect(call).not.toContain("openDepotOrders")

  const section = read("src/components/billing/branch-close-section.tsx")
  const fnStart = section.indexOf("function warningLines(")
  expect(fnStart).toBeGreaterThan(-1)
  const lines = section.slice(fnStart, section.indexOf("\n}\n", fnStart))
  expect(lines).toContain(
    "açık GetirBakım siparişi var; sipariş iptal edilmez ve teslim edilmeye devam eder, ancak şube kapanınca takip edemezsiniz",
  )
  expect(lines).toContain("açık BakımX siparişi var; sipariş iptal edilmez, ancak şube kapanınca takip edemezsiniz")
})
