import { describe, expect, test } from "bun:test"
import { MEMBER_DETAILS_CHANGED_MEANWHILE } from "@/lib/member-email-rules"
import {
  MEMBER_EMAIL_REMOVED_AUDIT_ACTION,
  removeMemberEmail,
  removeMemberEmailTx,
  type MemberEmailRemovalDb,
  type MemberEmailRemovalTx,
} from "./member-email-removal"

/**
 * #1448 — e-posta kaldırma, `@/lib/db` sahtelenmeden (repo-guardrails §7): en
 * küçük işlem yüzeyi bellek içinde taklit edilir; `$transaction` ya hep ya hiç.
 */

type UserArgs = Parameters<MemberEmailRemovalTx["user"]["updateMany"]>[0]
type Audit = Parameters<MemberEmailRemovalTx["auditLog"]["create"]>[0]["data"]
type State = {
  user: { id: string; workshopId: string; email: string | null; username: string | null; role: string }
  verifications: { userId: string }[]
  tokens: { userId: string; usedAt: Date | null }[]
  audits: Audit[]
  userWheres: UserArgs["where"][]
}

const NOW = new Date("2026-12-05T10:00:00.000Z")
const EARLIER = new Date("2026-12-05T09:30:00.000Z")

function fakeDb(user: Partial<State["user"]> = {}) {
  const state: State = {
    user: { id: "u1", workshopId: "w1", email: "usta@ornek.com", username: "usta", role: "usta", ...user },
    verifications: [{ userId: "u1" }, { userId: "u2" }],
    tokens: [
      { userId: "u1", usedAt: null },
      { userId: "u1", usedAt: EARLIER },
      { userId: "u2", usedAt: null },
    ],
    audits: [],
    userWheres: [],
  }
  const tx: MemberEmailRemovalTx = {
    user: {
      async updateMany({ where, data }) {
        state.userWheres.push(where)
        const u = state.user
        const hit =
          u.id === where.id &&
          u.workshopId === where.workshopId &&
          u.email === where.email &&
          u.username !== null &&
          !(where.role.notIn as string[]).includes(u.role)
        if (!hit) return { count: 0 }
        u.email = data.email
        return { count: 1 }
      },
    },
    memberEmailVerification: {
      async deleteMany({ where }) {
        const before = state.verifications.length
        state.verifications = state.verifications.filter((v) => v.userId !== where.userId)
        return { count: before - state.verifications.length }
      },
    },
    passwordResetToken: {
      async updateMany({ where, data }) {
        const hit = state.tokens.filter((t) => t.userId === where.userId && t.usedAt === null)
        for (const t of hit) t.usedAt = data.usedAt
        return { count: hit.length }
      },
    },
    auditLog: {
      async create({ data }) {
        state.audits.push(data)
        return {}
      },
    },
  }
  const db: MemberEmailRemovalDb = {
    async $transaction(fn) {
      const snapshot = structuredClone(state)
      try {
        return await fn(tx)
      } catch (e) {
        Object.assign(state, snapshot)
        throw e
      }
    },
  }
  return { db, tx, state }
}

const input = {
  workshopId: "w1",
  userId: "u1",
  actorUserId: "owner-1",
  email: "usta@ornek.com",
  username: "usta",
  now: NOW,
}

describe("removeMemberEmail (#1448)", () => {
  test("adres silinir, bekleyen doğrulama silinir, kullanılmamış sıfırlama bağlantıları ölür, denetim yazılır", async () => {
    const { db, state } = fakeDb()
    expect(await removeMemberEmail(db, input)).toEqual({ ok: true })
    expect(state.user.email).toBeNull()
    expect(state.verifications).toEqual([{ userId: "u2" }])
    expect(state.tokens).toEqual([
      { userId: "u1", usedAt: NOW },
      // Kullanılmış bağlantının damgası ezilmez; başka üyeninkine dokunulmaz.
      { userId: "u1", usedAt: EARLIER },
      { userId: "u2", usedAt: null },
    ])
    expect(state.audits).toEqual([
      {
        workshopId: "w1",
        actorUserId: "owner-1",
        entityType: "User",
        entityId: "u1",
        action: MEMBER_EMAIL_REMOVED_AUDIT_ACTION,
        metadataJson: JSON.stringify({ previousEmail: "usta@ornek.com", username: "usta" }),
      },
    ])
    expect(MEMBER_EMAIL_REMOVED_AUDIT_ACTION).toBe("member_email_removed")
  })

  test("yazım koşulu kiracıyı, kullanıcı adını ve e-posta zorunlu rolleri (DB CHECK'leri) aynalar", async () => {
    const { db, state } = fakeDb()
    await removeMemberEmail(db, input)
    expect(state.userWheres).toEqual([
      {
        id: "u1",
        workshopId: "w1",
        email: "usta@ornek.com",
        username: { not: null },
        role: { notIn: ["owner", "manager"] },
      },
    ])
  })

  const blocked: [string, Partial<State["user"]>][] = [
    ["adres bu arada değişti", { email: "baska@ornek.com" }],
    ["başka atölye", { workshopId: "w2" }],
    ["kullanıcı adı yok", { username: null }],
    ["rol bu arada müdür oldu", { role: "manager" }],
  ]
  for (const [name, user] of blocked) {
    test(`${name}: count 0 → anlamlı hata, başka hiçbir şey yazılmaz`, async () => {
      const { db, state } = fakeDb(user)
      const emailBefore = state.user.email
      expect(await removeMemberEmail(db, input)).toEqual({ ok: false, error: MEMBER_DETAILS_CHANGED_MEANWHILE })
      expect(state.user.email).toBe(emailBefore)
      expect(state.verifications).toHaveLength(2)
      expect(state.tokens.filter((t) => t.usedAt === null)).toHaveLength(2)
      expect(state.audits).toEqual([])
    })
  }
})

describe("removeMemberEmail auditAction (#1459)", () => {
  test("verilen denetim eylemi yazılır", async () => {
    const { db, state } = fakeDb()
    await removeMemberEmail(db, { ...input, auditAction: "workshop_user_email_removed" })
    expect(state.audits.map((a) => a.action)).toEqual(["workshop_user_email_removed"])
  })

  test("varsayılan eylem değişmez", async () => {
    const { db, state } = fakeDb()
    await removeMemberEmail(db, input)
    expect(state.audits.map((a) => a.action)).toEqual([MEMBER_EMAIL_REMOVED_AUDIT_ACTION])
  })
})

describe("removeMemberEmailTx — çağıranın işleminde (#1507)", () => {
  test("verilen işlemle yazar, kendi işlemini açmaz", async () => {
    const { db, tx, state } = fakeDb()
    let opened = 0
    const original = db.$transaction
    db.$transaction = async (fn) => {
      opened += 1
      return original(fn)
    }
    expect(await removeMemberEmailTx(tx, input)).toEqual({ ok: true })
    expect(opened).toBe(0)
    expect(state.user.email).toBeNull()
    expect(state.audits.map((a) => a.action)).toEqual([MEMBER_EMAIL_REMOVED_AUDIT_ACTION])
  })

  test("sarmalayıcı aynı gövdeyi tek işlemde koşar", async () => {
    const { db, state } = fakeDb()
    let opened = 0
    const original = db.$transaction
    db.$transaction = async (fn) => {
      opened += 1
      return original(fn)
    }
    expect(await removeMemberEmail(db, input)).toEqual({ ok: true })
    expect(opened).toBe(1)
    expect(state.user.email).toBeNull()
  })

  test("koşul tutmazsa işlem içinde de hiçbir şey yazılmaz", async () => {
    const { tx, state } = fakeDb({ role: "manager" })
    expect(await removeMemberEmailTx(tx, input)).toEqual({ ok: false, error: MEMBER_DETAILS_CHANGED_MEANWHILE })
    expect(state.user.email).toBe("usta@ornek.com")
    expect(state.verifications).toHaveLength(2)
    expect(state.audits).toEqual([])
  })
})
