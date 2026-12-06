import { describe, expect, test } from "bun:test"
import {
  canEditMemberEmail,
  evaluateAddMemberEmail,
  evaluateChangeMemberEmail,
  evaluateRemoveMemberEmail,
  evaluateAddOwnEmail,
  evaluateOwnEmailSelfServiceBlock,
  memberEmailConflictMessage,
  memberEmailRemoveRoleMessage,
  MEMBER_EDIT_FORBIDDEN,
  MEMBER_EMAIL_ALREADY_SET,
  MEMBER_EMAIL_NOT_SET,
  MEMBER_EMAIL_OTHER_ACCOUNT,
  MEMBER_EMAIL_PENDING_INVITE,
  MEMBER_EMAIL_REMOVE_NEEDS_USERNAME,
  MEMBER_EMAIL_SAME_WORKSHOP,
  MEMBER_EMAIL_OWN_ALREADY_SET,
  MEMBER_EMAIL_OWN_PENDING_INVITE,
  MEMBER_EMAIL_SELF,
  MEMBER_EMAIL_SELF_EDIT,
  MEMBER_EMAIL_UNCHANGED,
  MEMBER_EMAIL_SELF_SERVICE_IMPERSONATION,
  MEMBER_EMAIL_SELF_SERVICE_PASSWORD_CHANGE,
  type AddMemberEmailInput,
  type ChangeMemberEmailInput,
  type RemoveMemberEmailInput,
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

  test("eşit rütbe düzenlenemez (#1498); yönetici eşitine ekleyebilir", () => {
    expect(
      evaluate({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "m-2", role: "manager", email: null },
      })
    ).toBe(MEMBER_EDIT_FORBIDDEN)
    expect(
      evaluate({
        actor: { id: "owner-1", role: "owner", workshopId: "ws-1" },
        target: { id: "o-2", role: "owner", email: null },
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

const changeBase: ChangeMemberEmailInput = {
  actor: { id: "owner-1", role: "owner", workshopId: "ws-1" },
  target: { id: "usta-1", role: "usta", email: "eski@atolye.com" },
  newEmail: "yeni@atolye.com",
  emailOwner: null,
  hasLiveInvite: false,
}

function evaluateChange(patch: Partial<ChangeMemberEmailInput>) {
  return evaluateChangeMemberEmail({ ...changeBase, ...patch })
}

describe("evaluateChangeMemberEmail (#1448)", () => {
  test("engel yoksa null döner", () => {
    expect(evaluateChange({})).toBeNull()
  })

  test("kişi kendi e-postasını buradan değiştiremez (nötr mesaj)", () => {
    expect(evaluateChange({ target: { id: "owner-1", role: "owner", email: "o@atolye.com" } })).toBe(
      MEMBER_EMAIL_SELF_EDIT
    )
    expect(MEMBER_EMAIL_SELF_EDIT).toBe("Kendi e-postanızı buradan değiştiremezsiniz.")
  })

  test("üst rütbeli üye düzenlenemez (müdür → yönetici)", () => {
    expect(
      evaluateChange({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "o-1", role: "owner", email: "o@atolye.com" },
      })
    ).toBe(MEMBER_EDIT_FORBIDDEN)
  })

  test("müdür eşit rütbedeki başka bir müdürün adresini değiştiremez", () => {
    expect(
      evaluateChange({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "m-2", role: "manager", email: "m2@atolye.com" },
      })
    ).toBe(MEMBER_EDIT_FORBIDDEN)
  })

  test("müdür alt rütbedeki ustanın adresini değiştirebilir", () => {
    expect(evaluateChange({ actor: { id: "m-1", role: "manager", workshopId: "ws-1" } })).toBeNull()
  })

  test("yönetici müdürün (davetle gelen, kullanıcı adsız) ve başka yöneticinin adresini değiştirebilir", () => {
    expect(evaluateChange({ target: { id: "m-2", role: "manager", email: "m2@atolye.com" } })).toBeNull()
    expect(evaluateChange({ target: { id: "o-2", role: "owner", email: "o2@atolye.com" } })).toBeNull()
  })

  test("e-postası olmayan üyede değiştirme yok — önce ekleme", () => {
    expect(evaluateChange({ target: { id: "usta-1", role: "usta", email: null } })).toBe(MEMBER_EMAIL_NOT_SET)
  })

  test("yeni adres mevcut adresle aynıysa reddedilir", () => {
    expect(evaluateChange({ newEmail: "eski@atolye.com" })).toBe(MEMBER_EMAIL_UNCHANGED)
  })

  test("adres aynı atölyede başka üyedeyse ekip mesajı", () => {
    expect(evaluateChange({ emailOwner: { id: "u-9", workshopId: "ws-1" } })).toBe(MEMBER_EMAIL_SAME_WORKSHOP)
  })

  test("adres başka hesaptaysa atölye sızdırmayan mesaj", () => {
    expect(evaluateChange({ emailOwner: { id: "u-9", workshopId: "ws-2" } })).toBe(MEMBER_EMAIL_OTHER_ACCOUNT)
  })

  test("canlı davet varsa reddedilir; tekillik davetten önce gelir", () => {
    expect(evaluateChange({ hasLiveInvite: true })).toBe(MEMBER_EMAIL_PENDING_INVITE)
    expect(evaluateChange({ emailOwner: { id: "u-9", workshopId: "ws-2" }, hasLiveInvite: true })).toBe(
      MEMBER_EMAIL_OTHER_ACCOUNT
    )
  })

  test("sıra: kendi hesabı rütbeden, rütbe 'e-posta yok'tan, o da 'aynı adres'ten önce", () => {
    expect(
      evaluateChange({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "m-1", role: "owner", email: null },
      })
    ).toBe(MEMBER_EMAIL_SELF_EDIT)
    expect(
      evaluateChange({
        actor: { id: "m-1", role: "manager", workshopId: "ws-1" },
        target: { id: "o-1", role: "owner", email: null },
      })
    ).toBe(MEMBER_EDIT_FORBIDDEN)
    expect(
      evaluateChange({ target: { id: "usta-1", role: "usta", email: null }, newEmail: "eski@atolye.com" })
    ).toBe(MEMBER_EMAIL_NOT_SET)
    expect(
      evaluateChange({ newEmail: "eski@atolye.com", emailOwner: { id: "usta-1", workshopId: "ws-1" } })
    ).toBe(MEMBER_EMAIL_UNCHANGED)
  })
})

const removeBase: RemoveMemberEmailInput = {
  actor: { id: "owner-1", role: "owner", workshopId: "ws-1" },
  target: { id: "usta-1", role: "usta", email: "usta@atolye.com", username: "usta" },
}

function evaluateRemove(target: Partial<RemoveMemberEmailInput["target"]>, actor = removeBase.actor) {
  return evaluateRemoveMemberEmail({ actor, target: { ...removeBase.target, ...target } })
}

describe("evaluateRemoveMemberEmail (#1448)", () => {
  test("kullanıcı adı olan usta/çırakta engel yok", () => {
    expect(evaluateRemove({})).toBeNull()
    expect(evaluateRemove({ role: "cirak" })).toBeNull()
  })

  test("kişi kendi e-postasını buradan kaldıramaz (nötr mesaj)", () => {
    expect(evaluateRemove({ id: "owner-1", role: "owner" })).toBe(MEMBER_EMAIL_SELF_EDIT)
  })

  test("müdür alt rütbedeki ustanın adresini kaldırabilir; eşit rütbede kural rütbede durur", () => {
    const manager = { id: "m-1", role: "manager" as const, workshopId: "ws-1" }
    expect(evaluateRemove({}, manager)).toBeNull()
    expect(evaluateRemove({ id: "m-2", role: "manager" }, manager)).toBe(MEMBER_EDIT_FORBIDDEN)
  })

  test("üst rütbeli üye düzenlenemez (müdür → yönetici)", () => {
    expect(evaluateRemove({ id: "o-1", role: "owner" }, { id: "m-1", role: "manager", workshopId: "ws-1" })).toBe(
      MEMBER_EDIT_FORBIDDEN
    )
  })

  test("e-postası olmayan üyede kaldırılacak bir şey yok", () => {
    expect(evaluateRemove({ email: null })).toBe(MEMBER_EMAIL_NOT_SET)
  })

  test("davetle gelen (kullanıcı adsız) üyede kaldırma yok", () => {
    expect(evaluateRemove({ username: null })).toBe(MEMBER_EMAIL_REMOVE_NEEDS_USERNAME)
  })

  test("e-posta zorunlu rolde (müdür, yönetici) rol mesajı", () => {
    expect(evaluateRemove({ role: "manager" })).toBe(memberEmailRemoveRoleMessage("manager"))
    expect(memberEmailRemoveRoleMessage("manager")).toBe(
      "Servis Danışmanı rolü için e-posta zorunludur. Önce rolü Usta ya da Çırak yapın."
    )
    expect(evaluateRemove({ id: "o-2", role: "owner" })).toBe(memberEmailRemoveRoleMessage("owner"))
  })

  test("sıra: e-posta yok → kullanıcı adı yok → rol", () => {
    expect(evaluateRemove({ email: null, username: null, role: "manager" })).toBe(MEMBER_EMAIL_NOT_SET)
    expect(evaluateRemove({ username: null, role: "manager" })).toBe(MEMBER_EMAIL_REMOVE_NEEDS_USERNAME)
  })
})

describe("canEditMemberEmail (#1448)", () => {
  test("hedef kesinlikle düşük rütbede olmalı; yönetici her rütbede işlem yapar", () => {
    expect(canEditMemberEmail("manager", "usta")).toBe(true)
    expect(canEditMemberEmail("manager", "manager")).toBe(false)
    expect(canEditMemberEmail("manager", "owner")).toBe(false)
    expect(canEditMemberEmail("usta", "usta")).toBe(false)
    expect(canEditMemberEmail("usta", "cirak")).toBe(true)
    expect(canEditMemberEmail("owner", "manager")).toBe(true)
    expect(canEditMemberEmail("owner", "owner")).toBe(true)
  })

  test("bekleyen doğrulamayı yeniden gönderme/iptal (loadVerificationTarget, #1484): müdür emsal müdür için yapamaz, sahip yapar", () => {
    expect(canEditMemberEmail("manager", "manager")).toBe(false)
    expect(canEditMemberEmail("owner", "manager")).toBe(true)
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
