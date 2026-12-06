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
  const mgr = {
    isActive: true,
    workshopId: "w1",
    role: "manager" as const,
    team: null,
    memberships: [] as { workshopId: string; role: "owner" | "manager" | "usta"; isActive: boolean }[],
  }
  const base = {
    selfInitiated: false,
    target: { workshopId: "w1", role: "usta" as const, isActive: true },
    requester: mgr,
  }

  test("isteyen hâlâ yetkili ve hedef altında: ok", () => {
    expect(evaluateRequesterAuthority(base)).toBe("ok")
    expect(
      evaluateRequesterAuthority({
        ...base,
        target: { ...base.target, role: "manager" },
        requester: { ...mgr, role: "owner" },
      })
    ).toBe("ok")
  })

  test("hedef isteyenle eşit/üst rütbeye terfi ettiyse revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, target: { ...base.target, role: "manager" } })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, target: { ...base.target, role: "owner" } })).toBe("revoked")
  })

  test("isteyen düşürüldü (ekip yönetemez) ya da hedefin altına indi: revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, role: "usta" } })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, role: "cirak" } })).toBe("revoked")
  })

  test("isteyen pasifse, yoksa (null) ya da hedef atölyede üyeliği yoksa revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, isActive: false } })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: null })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: { ...mgr, workshopId: "w2" } })).toBe("revoked")
  })

  test("ekip izni: team.manage yoksa revoked, varsa ok, başka atölyenin ekibi yalnız kısıtlar (#1499)", () => {
    const withTeam = (workshopId: string, permissions: string[]) => ({ ...mgr, team: { workshopId, permissions } })
    expect(evaluateRequesterAuthority({ ...base, requester: withTeam("w1", ["order.edit"]) })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: withTeam("w1", ["team.manage"]) })).toBe("ok")
    expect(evaluateRequesterAuthority({ ...base, requester: withTeam("w2", ["order.edit"]) })).toBe("revoked")
    expect(evaluateRequesterAuthority({ ...base, requester: withTeam("w2", ["team.manage"]) })).toBe("ok")
  })

  test("sahip ekip izninden bağımsız yetkilidir", () => {
    expect(
      evaluateRequesterAuthority({
        ...base,
        requester: { ...mgr, role: "owner", team: { workshopId: "w1", permissions: [] } },
      })
    ).toBe("ok")
  })

  test("üyelik rolü User aynalamasına üstündür; şube değiştirmiş isteyen ok", () => {
    const switched = {
      ...mgr,
      workshopId: "w2",
      role: "usta" as const,
      memberships: [{ workshopId: "w1", role: "manager" as const, isActive: true }],
    }
    expect(evaluateRequesterAuthority({ ...base, requester: switched })).toBe("ok")
    // Hedef atölyedeki üyelik düşürüldüyse aynalama owner olsa da revoked.
    expect(
      evaluateRequesterAuthority({
        ...base,
        requester: { ...switched, role: "owner", memberships: [{ workshopId: "w1", role: "usta", isActive: true }] },
      })
    ).toBe("revoked")
    expect(
      evaluateRequesterAuthority({
        ...base,
        requester: { ...switched, memberships: [{ workshopId: "w1", role: "manager", isActive: false }] },
      })
    ).toBe("revoked")
  })

  test("aynı atölyede üyelik owner ama User.role usta: oturum reddeder, revoked", () => {
    expect(
      evaluateRequesterAuthority({
        ...base,
        requester: { ...mgr, role: "usta", memberships: [{ workshopId: "w1", role: "owner", isActive: true }] },
      })
    ).toBe("revoked")
  })

  test("hedef pasifse revoked", () => {
    expect(evaluateRequesterAuthority({ ...base, target: { ...base.target, isActive: false } })).toBe("revoked")
  })

  test("kendi başlattığı doğrulama etkilenmez (isteyen null, hedef pasif olsa da)", () => {
    expect(
      evaluateRequesterAuthority({
        selfInitiated: true,
        target: { workshopId: "w1", role: "owner", isActive: false },
        requester: null,
      })
    ).toBe("ok")
  })

  test("revoked için anlamlı Türkçe mesaj var", () => {
    expect(CONFIRM_MEMBER_EMAIL_MESSAGES.revoked).toContain("artık geçerli değil")
  })
})
