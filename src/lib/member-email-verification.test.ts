import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import {
  buildMemberEmailVerificationUrl,
  CONFIRM_MEMBER_EMAIL_MESSAGES,
  evaluateConfirmMemberEmail,
  evaluateRequesterAuthority,
  generateMemberEmailToken,
  hashMemberEmailToken,
  isMemberEmailVerificationExpired,
  MEMBER_EMAIL_VERIFICATION_TTL_MS,
  memberEmailVerificationExpiry,
  pendingVerificationState,
} from "./member-email-verification"

const NOW = new Date("2026-12-05T09:00:00.000Z")
const LATER = new Date(NOW.getTime() + 60_000)
const EARLIER = new Date(NOW.getTime() - 60_000)

describe("token ve süre (#1447)", () => {
  test("bağlantı 7 gün geçerlidir", () => {
    expect(MEMBER_EMAIL_VERIFICATION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000)
    expect(memberEmailVerificationExpiry(NOW).getTime() - NOW.getTime()).toBe(MEMBER_EMAIL_VERIFICATION_TTL_MS)
  })

  test("süre sınırı: tam bitiş anı dolmuş sayılır", () => {
    expect(isMemberEmailVerificationExpired(LATER, NOW)).toBe(false)
    expect(isMemberEmailVerificationExpired(NOW, NOW)).toBe(true)
    expect(isMemberEmailVerificationExpired(EARLIER, NOW)).toBe(true)
  })

  test("DB'de yalnız sha256 özeti durur; ham token URL-güvenli ve her seferinde farklı", () => {
    const a = generateMemberEmailToken()
    const b = generateMemberEmailToken()
    expect(a.token).not.toBe(b.token)
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a.tokenHash).toBe(createHash("sha256").update(a.token).digest("hex"))
    expect(hashMemberEmailToken(a.token)).toBe(a.tokenHash)
    expect(a.tokenHash).not.toContain(a.token)
  })

  test("doğrulama adresi /confirm-email/<token>, sondaki eğik çizgi yutulur", () => {
    expect(buildMemberEmailVerificationUrl("https://bakimx.com/", "abc")).toBe("https://bakimx.com/confirm-email/abc")
    expect(buildMemberEmailVerificationUrl("http://localhost:3001", "abc")).toBe(
      "http://localhost:3001/confirm-email/abc"
    )
  })
})

describe("ekip listesindeki durum", () => {
  test("satır yoksa none, süresi varsa pending, dolduysa expired", () => {
    expect(pendingVerificationState(null, NOW)).toBe("none")
    expect(pendingVerificationState(undefined, NOW)).toBe("none")
    expect(pendingVerificationState({ expiresAt: LATER }, NOW)).toBe("pending")
    expect(pendingVerificationState({ expiresAt: EARLIER }, NOW)).toBe("expired")
  })
})

describe("evaluateConfirmMemberEmail", () => {
  const row = { userId: "u1", email: "ali@ornek.com", previousEmail: null, expiresAt: LATER }

  test("geçerli bağlantı onaylanır", () => {
    expect(evaluateConfirmMemberEmail({ row, currentUserEmail: null, emailOwnerId: null, now: NOW })).toBe("ok")
  })

  test("satır yoksa geçersiz", () => {
    expect(evaluateConfirmMemberEmail({ row: null, currentUserEmail: null, emailOwnerId: null, now: NOW })).toBe(
      "invalid"
    )
  })

  test("süresi dolmuşsa expired (diğer koşullardan önce)", () => {
    expect(
      evaluateConfirmMemberEmail({
        row: { ...row, expiresAt: EARLIER },
        currentUserEmail: "baska@ornek.com",
        emailOwnerId: "u9",
        now: NOW,
      })
    ).toBe("expired")
  })

  test("istekten beri kullanıcının e-postası değiştiyse stale", () => {
    expect(
      evaluateConfirmMemberEmail({ row, currentUserEmail: "destek@ornek.com", emailOwnerId: null, now: NOW })
    ).toBe("stale")
    expect(
      evaluateConfirmMemberEmail({
        row: { ...row, previousEmail: "eski@ornek.com" },
        currentUserEmail: null,
        emailOwnerId: null,
        now: NOW,
      })
    ).toBe("stale")
  })

  test("önceki adres hâlâ aynıysa (CAS tutar) onaylanır", () => {
    expect(
      evaluateConfirmMemberEmail({
        row: { ...row, previousEmail: "eski@ornek.com" },
        currentUserEmail: "eski@ornek.com",
        emailOwnerId: null,
        now: NOW,
      })
    ).toBe("ok")
  })

  test("adres bu arada başka hesaba bağlandıysa email_taken", () => {
    expect(evaluateConfirmMemberEmail({ row, currentUserEmail: null, emailOwnerId: "u2", now: NOW })).toBe(
      "email_taken"
    )
  })

  test("her başarısızlık durumunun Türkçe metni var", () => {
    for (const key of ["invalid", "expired", "stale", "email_taken"] as const) {
      expect(CONFIRM_MEMBER_EMAIL_MESSAGES[key].length).toBeGreaterThan(10)
    }
  })
})

describe("evaluateRequesterAuthority (#1484)", () => {
  const mgr = { workshopId: "w1", role: "manager" as const, isActive: true }
  const base = { selfInitiated: false, target: { workshopId: "w1", role: "usta" as const }, requester: mgr }

  test("isteyen hâlâ yetkili ve hedef altında: ok", () => {
    expect(evaluateRequesterAuthority(base)).toBe("ok")
    expect(
      evaluateRequesterAuthority({ ...base, target: { workshopId: "w1", role: "manager" }, requester: { ...mgr, role: "owner" } })
    ).toBe("ok")
  })

  test("hedef isteyenle eşit/üst rütbeye terfi ettiyse revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, target: { workshopId: "w1", role: "manager" } })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, target: { workshopId: "w1", role: "owner" } })).toBe("revoked")
  })

  test("isteyen düşürüldüyse (ekip yönetemez) ya da hedefin altına indiyse revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, role: "usta" } })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, role: "cirak" } })).toBe("revoked")
  })

  test("isteyen pasifse, yoksa (null) ya da başka atölyedeyse revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, isActive: false } })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: null })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, workshopId: "w2" } })).toBe("revoked")
  })

  test("kendi başlattığı doğrulama etkilenmez (isteyen null olsa da)", () => {
    expect(
      evaluateRequesterAuthority({ selfInitiated: true, target: { workshopId: "w1", role: "owner" }, requester: null })
    ).toBe("ok")
  })

  test("revoked için anlamlı Türkçe mesaj var", () => {
    expect(CONFIRM_MEMBER_EMAIL_MESSAGES.revoked).toContain("artık geçerli değil")
  })
})
