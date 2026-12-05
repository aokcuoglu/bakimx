import { describe, expect, test } from "bun:test"
import {
  evaluateAddMemberEmail,
  evaluateAddOwnEmail,
  evaluateOwnEmailSelfServiceBlock,
  memberEmailConflictMessage,
  MEMBER_EDIT_FORBIDDEN,
  MEMBER_EMAIL_ALREADY_SET,
  MEMBER_EMAIL_OTHER_ACCOUNT,
  MEMBER_EMAIL_PENDING_INVITE,
  MEMBER_EMAIL_SAME_WORKSHOP,
  MEMBER_EMAIL_OWN_ALREADY_SET,
  MEMBER_EMAIL_OWN_PENDING_INVITE,
  MEMBER_EMAIL_SELF,
  MEMBER_EMAIL_SELF_SERVICE_IMPERSONATION,
  MEMBER_EMAIL_SELF_SERVICE_PASSWORD_CHANGE,
  type AddMemberEmailInput,
  type AddOwnEmailInput,
  type OwnEmailSelfServiceSession,
} from "@/lib/member-email-rules"

const base: AddMemberEmailInput = {
  actor: { id: "owner-1", role: "owner", workshopId: "ws-1" },
  target: { id: "usta-1", role: "usta", email: null },
  emailOwner: null,
  hasLiveInvite: false,
}

function evaluate(patch: Partial<AddMemberEmailInput>) {
  return evaluateAddMemberEmail({ ...base, ...patch })
}

describe("evaluateAddMemberEmail (#1442)", () => {
  test("engel yoksa null döner", () => {
    expect(evaluate({})).toBeNull()
  })

  test("kişi kendi e-postasını buradan ekleyemez", () => {
    expect(evaluate({ target: { id: "owner-1", role: "owner", email: null } })).toBe(MEMBER_EMAIL_SELF)
  })

  test("üst rütbeli üye düzenlenemez (müdür → yönetici)", () => {
    expect(
      evaluate({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "o-1", role: "owner", email: null },
      })
    ).toBe(MEMBER_EDIT_FORBIDDEN)
  })

  test("eşit rütbe düzenlenebilir", () => {
    expect(
      evaluate({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "m-2", role: "manager", email: null },
      })
    ).toBeNull()
  })

  test("hedefte zaten e-posta varsa reddedilir", () => {
    expect(evaluate({ target: { id: "usta-1", role: "usta", email: "usta@atolye.com" } })).toBe(
      MEMBER_EMAIL_ALREADY_SET
    )
  })

  test("adres aynı atölyede kayıtlıysa ekip mesajı", () => {
    expect(evaluate({ emailOwner: { workshopId: "ws-1" } })).toBe("Bu e-posta zaten ekibinizde kayıtlı.")
  })

  test("adres başka hesaptaysa atölye sızdırmayan mesaj", () => {
    expect(evaluate({ emailOwner: { workshopId: "ws-2" } })).toBe(
      "Bu e-posta başka bir hesaba bağlı. Farklı bir e-posta deneyin."
    )
  })

  test("aynı adrese canlı bekleyen davet varsa reddedilir", () => {
    expect(evaluate({ hasLiveInvite: true })).toBe(MEMBER_EMAIL_PENDING_INVITE)
  })

  test("tekillik denetimi davetten önce gelir", () => {
    expect(evaluate({ emailOwner: { workshopId: "ws-2" }, hasLiveInvite: true })).toBe(
      MEMBER_EMAIL_OTHER_ACCOUNT
    )
  })
})

describe("memberEmailConflictMessage (#1442)", () => {
  test("aynı atölye", () => {
    expect(memberEmailConflictMessage("ws-1", "ws-1")).toBe(MEMBER_EMAIL_SAME_WORKSHOP)
  })

  test("başka atölye", () => {
    expect(memberEmailConflictMessage("ws-2", "ws-1")).toBe(MEMBER_EMAIL_OTHER_ACCOUNT)
  })
})

describe("evaluateAddOwnEmail (#1449)", () => {
  const own: AddOwnEmailInput = {
    user: { email: null, workshopId: "ws-1" },
    emailOwner: null,
    hasLiveInvite: false,
  }
  const evaluateOwn = (patch: Partial<AddOwnEmailInput>) => evaluateAddOwnEmail({ ...own, ...patch })

  test("engel yoksa null döner", () => {
    expect(evaluateOwn({})).toBeNull()
  })

  test("hesapta zaten e-posta varsa eklenemez (önce gelir)", () => {
    expect(
      evaluateOwn({
        user: { email: "ali@ornek.com", workshopId: "ws-1" },
        emailOwner: { workshopId: "ws-2" },
        hasLiveInvite: true,
      })
    ).toBe(MEMBER_EMAIL_OWN_ALREADY_SET)
  })

  test("adres aynı iş yerinde başka kullanıcıdaysa ekip mesajı", () => {
    expect(evaluateOwn({ emailOwner: { workshopId: "ws-1" }, hasLiveInvite: true })).toBe(
      MEMBER_EMAIL_SAME_WORKSHOP
    )
  })

  test("adres başka hesaptaysa iş yeri sızdırılmadan genel mesaj", () => {
    expect(evaluateOwn({ emailOwner: { workshopId: "ws-2" } })).toBe(MEMBER_EMAIL_OTHER_ACCOUNT)
  })

  test("iş yerinde aynı adrese canlı davet varsa yöneticiye yönlendirir", () => {
    expect(evaluateOwn({ hasLiveInvite: true })).toBe(MEMBER_EMAIL_OWN_PENDING_INVITE)
  })
})

describe("evaluateOwnEmailSelfServiceBlock (#1449)", () => {
  const session: OwnEmailSelfServiceSession = { impersonatorAdminId: undefined, mustChangePassword: false, email: null }

  test("e-postasız, kendi oturumundaki kullanıcı engellenmez", () => {
    expect(evaluateOwnEmailSelfServiceBlock(session)).toBeNull()
    expect(evaluateOwnEmailSelfServiceBlock({ ...session, impersonatorAdminId: null })).toBeNull()
  })

  test("destek oturumu reddedilir (diğer engellerden önce)", () => {
    expect(
      evaluateOwnEmailSelfServiceBlock({
        impersonatorAdminId: "admin-1",
        mustChangePassword: true,
        email: "ali@ornek.com",
      })
    ).toBe(MEMBER_EMAIL_SELF_SERVICE_IMPERSONATION)
  })

  test("geçici şifreli hesap önce şifresini değiştirmeli", () => {
    expect(evaluateOwnEmailSelfServiceBlock({ ...session, mustChangePassword: true, email: "ali@ornek.com" })).toBe(
      MEMBER_EMAIL_SELF_SERVICE_PASSWORD_CHANGE
    )
  })

  test("e-postası olan hesap profil akışını kullanamaz (yalnız ekleme; sahibin değişikliği korunur)", () => {
    expect(evaluateOwnEmailSelfServiceBlock({ ...session, email: "ali@ornek.com" })).toBe(MEMBER_EMAIL_OWN_ALREADY_SET)
  })
})
