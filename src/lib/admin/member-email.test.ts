import { expect, test } from "bun:test"
import { MEMBER_EMAIL_ALREADY_SET } from "@/lib/member-email-rules"
import {
  ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT,
  ADMIN_MEMBER_EMAIL_PENDING_INVITE,
  ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION,
  ADMIN_MEMBER_EMAIL_SAME_WORKSHOP,
  adminMemberEmailConflictMessage,
  evaluateAdminAddMemberEmail,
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
