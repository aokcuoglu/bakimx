import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("yeniden açma action'ı admin yetkisi + doğrulama + işlemle korunur (#1191)", () => {
  const src = read("src/app/admin/branch-actions.ts")
  expect(src.startsWith('"use server"')).toBe(true)
  expect(src).toContain('requireAdminCapability("manageWorkshops")')
  expect(src).toContain("reopenBranchSchema.safeParse(")
  expect(src).toContain("prisma.$transaction(")
  expect(src).toContain("reopenBranchTx(")
  // Yetki kapısı doğrulamadan ve yazımdan önce gelir.
  expect(src.indexOf("requireAdminCapability(")).toBeLessThan(src.indexOf("safeParse("))
})

test("reopenBranchTx kilitten SONRA yazar; denetim kaydı aynı işlemde, kayıt silinmez (#1191)", () => {
  const full = read("src/lib/branches/reopen-branch-tx.ts")
  const src = full.slice(full.indexOf("export async function reopenBranchTx("))
  expect(src.length).toBeGreaterThan(0)
  const lock = src.indexOf("lockAccountThenBranchesTx(")
  expect(lock).toBeGreaterThan(-1)
  expect(lock).toBeLessThan(src.indexOf("readSlots("))
  expect(lock).toBeLessThan(src.indexOf("closedAt: null"))
  expect(src).toContain("tx.auditLog.create(")
  expect(src).toContain('action: "branch_reopened"')
  expect(src).not.toContain("AuditLogAction(")
  expect(full).not.toContain('from "@/lib/audit"')
  expect(src).not.toMatch(/\.(delete|deleteMany)\(/)
  // Kapalı şubede yazma kilidi yeniden açmayı da engellerdi.
  expect(src).not.toContain("assertBranchOpenTx(")
})

test("reopenBranchTx betik tarafından içe aktarılabilir: göreli içe aktarım, e-posta yok (#1216)", () => {
  const full = read("src/lib/branches/reopen-branch-tx.ts")
  expect(full).not.toContain('from "@/')
  expect(full).not.toContain("server-only")
  expect(full).not.toContain("sendSystemEmail")
  expect(read("src/lib/billing/account-resolve.ts")).not.toContain('from "@/')
})

test("e-posta işlemden SONRA gider ve geri almaz (#1216)", () => {
  const src = read("src/app/admin/branch-actions.ts")
  expect(src.indexOf("prisma.$transaction(")).toBeGreaterThan(-1)
  expect(src.indexOf("prisma.$transaction(")).toBeLessThan(src.indexOf("notifyBranchReopened("))
  expect(src).toContain(".catch(")
})

test("sayaçlar süzgeçli listeye gider; uyarı ve e-posta metni sabit (#1216)", () => {
  const page = read("src/app/admin/page.tsx")
  expect(page).toContain("/admin/workshops?branchStatus=open")
  expect(page).toContain("/admin/workshops?branchStatus=closed")
  expect(read("src/app/admin/reopen-branch-button.tsx")).toContain(
    "Şube açılacak ancak sahip erişimi geri verilemez; önce ana şubede bir sahibi etkinleştirin.",
  )
})

test("bildirim alıcısı tek sahip tanımından gelir; toast kime gittiğini ayırır (#1466)", () => {
  expect(read("src/lib/admin/branch-reopen-notice.ts")).toContain("resolveBranchReopenRecipient(")
  expect(read("src/app/admin/reopen-branch-button.tsx")).toContain("notifiedTo")
  expect(read("src/app/admin/branch-actions.ts")).not.toContain("recipient.email")
})
