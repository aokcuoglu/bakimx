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
  // Sahip bildirimi ve denetim satırı paylaşılan yardımcıdan geçer (#1474); yazımdan sonra.
  const notify = fn.indexOf("recordOwnerEmailNotice(")
  expect(notify).toBeGreaterThan(write)
  expect(fn).toContain('kind: "added"')
  expect(fn).toContain("notifyOwnersMemberEmailAdded(")
  expect(fn).not.toContain('"workshop_user_email_notice"')
  // Yardımcı bildirimi try/catch içinde yapar, sonucu denetime yazar ve sessiz kalmaz.
  const recorder = fnBody(actions(), "async function recordOwnerEmailNotice")
  expect(recorder.indexOf("} catch")).toBeGreaterThan(recorder.indexOf("await send()"))
  expect(recorder.indexOf('"workshop_user_email_notice"')).toBeGreaterThan(recorder.indexOf("await send()"))
  expect(recorder).toContain('kind: i.kind')
  expect(recorder).toContain("console.error(")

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

for (const [name, evaluate, write, notify] of [
  ["changeWorkshopUserEmail", "evaluateAdminChangeMemberEmail(", "changeAdminMemberEmail(prisma", "notifyOwnersMemberEmailChanged("],
  ["removeWorkshopUserEmail", "evaluateAdminRemoveMemberEmail(", "removeMemberEmail(prisma", "notifyOwnersMemberEmailRemoved("],
] as const) {
  test(`${name}: founder kapısı önce, kiracı eşlemesi, platform yöneticisi okunur, karar yazımdan önce (#1459)`, () => {
    const fn = fnBody(actions(), `export async function ${name}`)
    expect(fn).toContain('requireAdminCapability("manageWorkshops")')
    if (name === "changeWorkshopUserEmail") {
      expect(fn.indexOf("requireAdminCapability(")).toBeLessThan(fn.indexOf("addMemberEmailSchema.safeParse"))
    }
    expect(fn).toContain("where: { id: userId, workshopId }")
    expect(fn).toContain("platformAdmin: { select: { id: true } }")
    expect(fn).not.toContain("prisma.user.update")
    expect(fn.indexOf(evaluate)).toBeGreaterThan(0)
    expect(fn.indexOf(evaluate)).toBeLessThan(fn.indexOf(write))
  })

  test(`${name}: bildirimler yazımdan sonra, sahip bildirimi ayrı denetim satırına düşer (#1459)`, () => {
    const src = actions()
    const fn = fnBody(src, `export async function ${name}`)
    const writeAt = fn.indexOf(write)
    expect(fn.indexOf("sendMemberEmailChangeNotice(")).toBeGreaterThan(writeAt)
    expect(fn.indexOf(notify)).toBeGreaterThan(fn.indexOf("sendMemberEmailChangeNotice("))
    expect(fn.indexOf("revalidatePath(")).toBeGreaterThan(fn.indexOf(notify))
    const helper = fnBody(src, "async function recordOwnerEmailNotice")
    expect(helper).toContain('"workshop_user_email_notice"')
    expect(helper).toContain("console.error(")
  })
}

test("e-posta değiştir/kaldır menü maddeleri canManage bloğunda; kaldırma onayı AlertDialog (#1459)", () => {
  const ui = read("src/app/admin/workshop-user-actions.tsx")
  const block = ui.slice(ui.indexOf("canManage && <>"))
  expect(block).toContain("E-postayı değiştir")
  expect(block).toContain("E-postayı kaldır")
  expect(ui.indexOf("E-postayı değiştir")).toBeGreaterThan(ui.indexOf("canManage && <>"))
  expect(ui.indexOf("<MailX />")).toBeGreaterThan(ui.indexOf("canManage && <>"))
  expect(read("src/app/admin/remove-workshop-user-email-dialog.tsx")).toContain("@/components/ui/alert-dialog")
})

test("e-posta maddeleri sunucunun reddettiği durumda kapalı; gerekçe maddenin dışında, opaklıksız, aria-describedby ile (#1459)", () => {
  const ui = read("src/app/admin/workshop-user-actions.tsx")
  expect(ui).toContain("evaluateAdminChangeMemberEmail(")
  expect(ui).toContain("disabled={changeBlocked}")
  expect(ui).toContain("disabled={removeBlock !== null}")
  expect(ui).toContain("useId()")
  expect(ui).toContain("aria-describedby={removeBlock ? emailReasonId : undefined}")
  // Gerekçe devre dışı maddenin içinde değil (opacity-50 kontrastı düşürür) ve tek kez basılır.
  expect(ui).toContain('<p id={emailReasonId} className="px-2 py-1.5 text-xs text-muted-foreground">{removeBlock}</p>')
  expect(ui.match(/\{removeBlock\}/g)?.length).toBe(1)
})

test("platform yöneticisi adresi ekleme ve değiştirmede yazımdan önce reddedilir (#1474)", () => {
  const src = actions()
  expect(src).toContain('from "@/lib/admin/platform-admin-address"')
  const helper = read("src/lib/admin/platform-admin-address.ts")
  expect(helper).toContain("isAdminEmail(email)")
  expect(helper).toContain('mode: "insensitive"')
  expect(helper).toContain("platformAdmin: { isNot: null }")
  for (const [name, evaluate, write] of [
    ["addWorkshopUserEmail", "evaluateAdminAddMemberEmail(", "writeAdminMemberEmail("],
    ["changeWorkshopUserEmail", "evaluateAdminChangeMemberEmail(", "changeAdminMemberEmail("],
  ] as const) {
    const fn = fnBody(src, `export async function ${name}`)
    expect(fn).toContain("newEmailIsPlatformAdmin: await isPlatformAdminAddress(prisma, normalizedEmail)")
    expect(fn.indexOf("isPlatformAdminAddress(")).toBeLessThan(fn.indexOf(write))
    expect(fn.indexOf(evaluate)).toBeLessThan(fn.indexOf(write))
  }
})
