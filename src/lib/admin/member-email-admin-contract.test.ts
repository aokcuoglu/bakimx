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
})

test("konsoldan e-posta ekleme: yalnız boş adrese yazar, çakışma anlamlı mesaja çevrilir (#1450)", () => {
  const fn = fnBody(actions(), "export async function addWorkshopUserEmail")
  expect(fn).toContain("updateMany({")
  expect(fn).toContain("where: { id: userId, workshopId, email: null }")
  expect(fn).not.toContain("prisma.user.update(")
  expect(fn).toContain('isUniqueConstraintError(e, "email")')
})

test("konsoldan e-posta ekleme: denetim kaydı yazılır, sahip bildirimi yazımı düşürmez (#1450)", () => {
  const fn = fnBody(actions(), "export async function addWorkshopUserEmail")
  expect(fn).toContain('"workshop_user_email_added"')
  expect(fn.indexOf("updateMany(")).toBeLessThan(fn.indexOf('"workshop_user_email_added"'))
  const notify = fn.indexOf("notifyOwnersMemberEmailAdded(")
  expect(notify).toBeGreaterThan(fn.indexOf('"workshop_user_email_added"'))
  // Bildirim try/catch içinde: hata yöneticiye "başarısız" dönmez, yazım zaten kalıcı.
  const tryBefore = fn.lastIndexOf("try {", notify)
  expect(tryBefore).toBeGreaterThan(fn.indexOf('"workshop_user_email_added"'))
  expect(fn.indexOf("} catch", notify)).toBeGreaterThan(notify)

  const notice = read("src/lib/admin/member-email-notice.ts")
  expect(notice).toContain('audience: "workshop"')
  expect(notice).toContain('"member_email_added_by_support"')
})

test("rol hatası konsoldaki E-posta ekle yolunu gösterir, kiracı ayarlarına yönlendirmez (#1450)", () => {
  const fn = fnBody(actions(), "export async function updateWorkshopUserRole")
  expect(fn).toContain("E-posta ekle")
  expect(fn).not.toContain("Ayarlar → Üyeler")
})

test("E-posta ekle menü maddesi yalnız yönetebilen ve e-postasız satırda (#1450)", () => {
  const ui = read("src/app/admin/workshop-user-actions.tsx")
  expect(ui).toContain("AddWorkshopUserEmailDialog")
  expect(ui).toMatch(/canManage && <>\{!user\.email && <DropdownMenuItem/)
})
