import { expect, test } from "bun:test"
import {
  MEMBER_EMAIL_ALREADY_SET,
  MEMBER_EMAIL_NOT_SET,
  MEMBER_EMAIL_REMOVE_NEEDS_USERNAME,
  MEMBER_EMAIL_UNCHANGED,
  memberEmailRemoveRoleMessage,
} from "@/lib/member-email-rules"
import {
  ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT,
  ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN,
  ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN_ADDRESS,
  ADMIN_MEMBER_EMAIL_PENDING_INVITE,
  ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION,
  ADMIN_MEMBER_EMAIL_SAME_WORKSHOP,
  adminMemberEmailConflictMessage,
  evaluateAdminAddMemberEmail,
  evaluateAdminChangeMemberEmail,
  evaluateAdminRemoveMemberEmail,
} from "./member-email"

const base = { workshopId: "w1", target: { email: null }, emailOwner: null, hasLiveInvite: false }

test("engel yoksa null döner (#1450)", () => {
  expect(evaluateAdminAddMemberEmail(base)).toBeNull()
})

test("e-postası olan kullanıcıya ikinci adres eklenmez", () => {
  expect(evaluateAdminAddMemberEmail({ ...base, target: { email: "a@x.com" } })).toBe(MEMBER_EMAIL_ALREADY_SET)
})

test("adres bu iş yerinde başka kullanıcıdaysa aynı iş yeri mesajı", () => {
  expect(evaluateAdminAddMemberEmail({ ...base, emailOwner: { workshopId: "w1" } })).toBe(
    ADMIN_MEMBER_EMAIL_SAME_WORKSHOP,
  )
})

test("adres başka iş yerindeki hesaptaysa genel mesaj; kimlik sızmaz", () => {
  const msg = evaluateAdminAddMemberEmail({ ...base, emailOwner: { workshopId: "w-other-123" } })
  expect(msg).toBe(ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT)
  expect(msg).not.toContain("w-other-123")
  expect(adminMemberEmailConflictMessage("w-other-123", "w1")).not.toContain("w1")
})

test("bekleyen canlı davet eklemeyi engeller", () => {
  expect(evaluateAdminAddMemberEmail({ ...base, hasLiveInvite: true })).toBe(ADMIN_MEMBER_EMAIL_PENDING_INVITE)
})

test("öncelik: mevcut e-posta > adres sahibi > davet", () => {
  expect(
    evaluateAdminAddMemberEmail({
      workshopId: "w1",
      target: { email: "a@x.com" },
      emailOwner: { workshopId: "w2" },
      hasLiveInvite: true,
    }),
  ).toBe(MEMBER_EMAIL_ALREADY_SET)
  expect(
    evaluateAdminAddMemberEmail({ ...base, emailOwner: { workshopId: "w2" }, hasLiveInvite: true }),
  ).toBe(ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT)
})

test("adres başka kullanıcı için doğrulama bekliyorsa alınmış sayılır (#1447)", () => {
  expect(evaluateAdminAddMemberEmail({ ...base, hasPendingVerificationForOther: true })).toBe(
    ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION,
  )
  expect(evaluateAdminAddMemberEmail({ ...base, hasPendingVerificationForOther: false })).toBeNull()
  // Adres sahibi ve davet önce gelir; bekleyen doğrulama en son engel.
  expect(
    evaluateAdminAddMemberEmail({ ...base, hasLiveInvite: true, hasPendingVerificationForOther: true }),
  ).toBe(ADMIN_MEMBER_EMAIL_PENDING_INVITE)
})

const change = {
  workshopId: "w1",
  actorUserId: "admin-1",
  target: { id: "u1", email: "eski@x.com", isPlatformAdmin: false },
  newEmail: "yeni@x.com",
  emailOwner: null,
  hasLiveInvite: false,
}

test("değiştirme: engel yoksa null (#1459)", () => {
  expect(evaluateAdminChangeMemberEmail(change)).toBeNull()
})

test("değiştirme: aktörün kendisi ve platform yöneticisi reddedilir", () => {
  expect(evaluateAdminChangeMemberEmail({ ...change, actorUserId: "u1" })).toBe(ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN)
  expect(
    evaluateAdminChangeMemberEmail({ ...change, target: { ...change.target, isPlatformAdmin: true } }),
  ).toBe(ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN)
})

test("değiştirme: e-postasız ve aynı adres reddedilir", () => {
  expect(evaluateAdminChangeMemberEmail({ ...change, target: { ...change.target, email: null } })).toBe(
    MEMBER_EMAIL_NOT_SET,
  )
  expect(evaluateAdminChangeMemberEmail({ ...change, newEmail: "eski@x.com" })).toBe(MEMBER_EMAIL_UNCHANGED)
})

test("değiştirme: adres başkasında → aynı/başka iş yeri mesajı; kendisindeyse geçer", () => {
  expect(evaluateAdminChangeMemberEmail({ ...change, emailOwner: { id: "u2", workshopId: "w1" } })).toBe(
    ADMIN_MEMBER_EMAIL_SAME_WORKSHOP,
  )
  expect(evaluateAdminChangeMemberEmail({ ...change, emailOwner: { id: "u2", workshopId: "w2" } })).toBe(
    ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT,
  )
  expect(evaluateAdminChangeMemberEmail({ ...change, emailOwner: { id: "u1", workshopId: "w1" } })).toBeNull()
})

test("değiştirme: bekleyen davet ve başkasının bekleyen doğrulaması reddedilir", () => {
  expect(evaluateAdminChangeMemberEmail({ ...change, hasLiveInvite: true })).toBe(ADMIN_MEMBER_EMAIL_PENDING_INVITE)
  expect(evaluateAdminChangeMemberEmail({ ...change, hasPendingVerificationForOther: true })).toBe(
    ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION,
  )
})

const remove = {
  actorUserId: "admin-1",
  target: { id: "u1", email: "usta@x.com", username: "usta", role: "usta" as const, isPlatformAdmin: false },
}

test("kaldırma: kullanıcı adlı usta için engel yok (#1459)", () => {
  expect(evaluateAdminRemoveMemberEmail(remove)).toBeNull()
})

test("kaldırma: aktörün kendi hesabı reddedilir (#1459)", () => {
  expect(evaluateAdminRemoveMemberEmail({ ...remove, actorUserId: "u1" })).toBe(ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN)
})

test("kaldırma: platform yöneticisi, e-postasız, kullanıcı adsız ve e-posta zorunlu rol reddedilir", () => {
  expect(evaluateAdminRemoveMemberEmail({ ...remove, target: { ...remove.target, isPlatformAdmin: true } })).toBe(
    ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN,
  )
  expect(evaluateAdminRemoveMemberEmail({ ...remove, target: { ...remove.target, email: null } })).toBe(
    MEMBER_EMAIL_NOT_SET,
  )
  expect(evaluateAdminRemoveMemberEmail({ ...remove, target: { ...remove.target, username: null } })).toBe(
    MEMBER_EMAIL_REMOVE_NEEDS_USERNAME,
  )
  expect(evaluateAdminRemoveMemberEmail({ ...remove, target: { ...remove.target, role: "owner" } })).toBe(
    memberEmailRemoveRoleMessage("owner"),
  )
  expect(evaluateAdminRemoveMemberEmail({ ...remove, target: { ...remove.target, role: "manager" } })).toBe(
    memberEmailRemoveRoleMessage("manager"),
  )
})

test("platform yöneticisi adresi eklemede reddedilir; normal adres geçer (#1474)", () => {
  expect(evaluateAdminAddMemberEmail({ ...base, newEmailIsPlatformAdmin: true })).toBe(
    ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN_ADDRESS,
  )
  expect(evaluateAdminAddMemberEmail({ ...base, newEmailIsPlatformAdmin: false })).toBeNull()
})

test("platform yöneticisi adresi değiştirmede reddedilir; normal adres geçer (#1474)", () => {
  const input = {
    workshopId: "w1",
    actorUserId: "actor",
    target: { id: "u1", email: "old@x.com", isPlatformAdmin: false },
    newEmail: "new@x.com",
    emailOwner: null,
    hasLiveInvite: false,
  }
  expect(evaluateAdminChangeMemberEmail({ ...input, newEmailIsPlatformAdmin: true })).toBe(
    ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN_ADDRESS,
  )
  expect(evaluateAdminChangeMemberEmail(input)).toBeNull()
})
