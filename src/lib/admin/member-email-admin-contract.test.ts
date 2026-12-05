import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

/** `export async function <name>` gövdesi (ilk sütun-0 `}` satırına kadar). */
function fnBody(src: string, signature: string): string {
  const start = src.indexOf(signature)
  expect(start).toBeGreaterThanOrEqual(0)
  const body = src.slice(start)
  return body.slice(0, body.indexOf("\n}\n"))
}

const actions = () => read("src/app/admin/actions.ts")

test("konsoldan e-posta ekleme: founder kapısı doğrulamadan önce, kiracı eşlemesi sunucuda (#1450)", () => {
  const fn = fnBody(actions(), "export async function addWorkshopUserEmail")
  expect(fn).toContain('requireAdminCapability("manageWorkshops")')
  expect(fn.indexOf("requireAdminCapability(")).toBeLessThan(fn.indexOf("addMemberEmailSchema.safeParse"))
  expect(fn).toContain("where: { id: userId, workshopId }")
  expect(fn).toContain("evaluateAdminAddMemberEmail(")
  expect(fn).toContain("isInviteExpired(")
  expect(fn.indexOf("evaluateAdminAddMemberEmail(")).toBeLessThan(fn.indexOf("writeAdminMemberEmail("))
  // #1447: başka kullanıcının süresi dolmamış bekleyen doğrulaması adresi alınmış sayar.
  expect(fn).toContain("prisma.memberEmailVerification.findFirst(")
  expect(fn).toContain("userId: { not: userId }, expiresAt: { gt: new Date() }")
  expect(fn).toContain("hasPendingVerificationForOther:")
})

test("konsoldan e-posta ekleme: yazım+denetim tek işlemde, bildirim işlem sonrası try içinde (#1450)", () => {
  const fn = fnBody(actions(), "export async function addWorkshopUserEmail")
  // Yazım ve denetim kaydı paylaşılan yardımcıda tek işlemde (davranışı member-email-write.test.ts).
  expect(fn).toContain("writeAdminMemberEmail(prisma")
  expect(fn).not.toContain("prisma.user.update")
  const write = fn.indexOf("writeAdminMemberEmail(")
  const notify = fn.indexOf("notifyOwnersMemberEmailAdded(")
  expect(notify).toBeGreaterThan(write)
  // Bildirim try/catch içinde: hata yöneticiye "başarısız" dönmez, yazım zaten kalıcı.
  expect(fn.lastIndexOf("try {", notify)).toBeGreaterThan(write)
  expect(fn.indexOf("} catch", notify)).toBeGreaterThan(notify)
  // Bildirim sonucu ayrı denetim satırına düşer; tespit kontrolü sessiz kalmaz.
  const noticeAudit = fn.indexOf('"workshop_user_email_notice"')
  expect(noticeAudit).toBeGreaterThan(notify)
  expect(fn).toContain("console.error(")

  const helper = read("src/lib/admin/member-email-write.ts")
  expect(helper).toContain("$transaction(")
  expect(helper).toContain("where: { id: i.userId, workshopId: i.workshopId, email: null }")
  expect(helper).toContain('"workshop_user_email_added"')

  const notice = read("src/lib/admin/member-email-notice.ts")
  expect(notice).toContain('audience: "workshop"')
  expect(notice).toContain('"member_email_added_by_support"')
})

test("rol hatası konsoldaki E-posta ekle yolunu gösterir, kiracı ayarlarına yönlendirmez (#1450)", () => {
  const fn = fnBody(actions(), "export async function updateWorkshopUserRole")
  expect(fn).toContain("E-posta ekle")
  expect(fn).not.toContain("Ayarlar → Üyeler")
  // Şifre bağlantısı hatası e-posta eklemenin kurucuya özel olduğunu söyler (support o maddeyi görmez).
  expect(fnBody(actions(), "export async function sendUserPasswordReset")).toContain("bir kurucu yönetici")
})

test("E-posta ekle menü maddesi yalnız yönetebilen ve e-postasız satırda (#1450)", () => {
  const ui = read("src/app/admin/workshop-user-actions.tsx")
  expect(ui).toContain("AddWorkshopUserEmailDialog")
  expect(ui).toMatch(/canManage && <>\{!user\.email && <DropdownMenuItem/)
})
