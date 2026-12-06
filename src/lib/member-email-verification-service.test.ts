import { describe, expect, test } from "bun:test"
import type { UserRole } from "@prisma/client"
import type { SystemEmailParams } from "@/lib/emails/send-system-email"
import { RESET_RESEND_COOLDOWN_MS } from "@/lib/password-reset"
import { hashMemberEmailToken, memberEmailVerificationExpiry } from "@/lib/member-email-verification"
import {
  cancelMemberEmailVerification,
  confirmMemberEmailVerification,
  loadMemberEmailVerificationByToken,
  requestMemberEmailVerification,
  resendMemberEmailVerification,
  type MemberEmailVerificationDb,
  type MemberEmailVerificationDeps,
  type MemberEmailVerificationScope,
  type MemberEmailVerificationTx,
  type StoredMemberEmailVerification,
} from "./member-email-verification-service"

/**
 * #1447 — servis çekirdeği, `@/lib/db` sahtelenmeden (repo-guardrails §7):
 * bellek içi en küçük Prisma yüzeyi `deps.db` ile verilir. `$transaction`
 * gerçeği gibi ya hep ya hiç: geri çağrı fırlatırsa durum eski hâline döner.
 */

type UserRow = {
  id: string
  email: string | null
  username: string | null
  firstName: string | null
  workshopId: string
  workshopName: string
  role?: UserRole
  isActive?: boolean
  team?: { workshopId: string; permissions: string[] } | null
  memberships?: { workshopId: string; role: UserRole; isActive: boolean }[]
}
type Row = Omit<StoredMemberEmailVerification, "user" | "requestedBy">
type Audit = Parameters<MemberEmailVerificationTx["auditLog"]["create"]>[0]["data"]
type ResetToken = { userId: string; usedAt: Date | null }
type State = { users: UserRow[]; rows: Row[]; audits: Audit[]; tokens: ResetToken[] }

const P2002 = Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["email"] } })

/** Varsayılan isteyen: aynı atölyede aktif servis müdürü. */
const MANAGER: UserRow = {
  id: "m1",
  email: "mudur@ornek.com",
  username: null,
  firstName: "Müdür",
  workshopId: "w1",
  workshopName: "Usta Oto",
  role: "manager",
}

function matches(row: Row, where: Record<string, unknown>, now: Date): boolean {
  if ("id" in where && row.id !== where.id) return false
  if ("userId" in where && row.userId !== where.userId) return false
  if ("email" in where && row.email !== where.email) return false
  if ("tokenHash" in where && row.tokenHash !== where.tokenHash) return false
  if ("expiresAt" in where) {
    const gt = (where.expiresAt as { gt: Date }).gt ?? now
    if (!(row.expiresAt.getTime() > gt.getTime())) return false
  }
  return true
}

function fakeDb(
  initial: { users: UserRow[]; rows?: Row[]; tokens?: ResetToken[] },
  hooks: { userUpdateError?: unknown; auditError?: unknown; beforeTransaction?: (s: State) => void } = {}
) {
  const state: State = {
    users: [MANAGER, ...initial.users].map((u) => ({ ...u })),
    rows: [...(initial.rows ?? [])],
    audits: [],
    tokens: (initial.tokens ?? []).map((t) => ({ ...t })),
  }
  let nextId = 1
  const now = new Date()

  const view = (row: Row | undefined): StoredMemberEmailVerification | null => {
    if (!row) return null
    const u = state.users.find((x) => x.id === row.userId)!
    const req = row.requestedById ? state.users.find((x) => x.id === row.requestedById) : undefined
    return {
      ...row,
      requestedBy: req
        ? {
            workshopId: req.workshopId,
            role: req.role ?? "usta",
            isActive: req.isActive ?? true,
            team: req.team ?? null,
            memberships: req.memberships ?? [],
          }
        : null,
      user: {
        role: u.role ?? "usta",
        isActive: u.isActive ?? true,
        email: u.email,
        username: u.username,
        firstName: u.firstName,
        workshopId: u.workshopId,
        workshop: { name: u.workshopName },
      },
    }
  }
  const deleteMany = async ({ where }: { where: Record<string, unknown> }) => {
    const before = state.rows.length
    state.rows = state.rows.filter((r) => !matches(r, where, now))
    return { count: before - state.rows.length }
  }

  const ops: string[] = []
  const tx: MemberEmailVerificationTx = {
    $queryRaw: (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      ops.push(`lock:${strings.join("?").includes('"Workshop"') ? "workshop" : "other"}:${String(values[0])}`)
      return []
    }) as unknown as MemberEmailVerificationTx["$queryRaw"],
    memberEmailVerification: {
      deleteMany: (args) => {
        ops.push("deleteRow")
        return deleteMany(args)
      },
    },
    user: {
      async updateMany({ where, data }) {
        ops.push("updateUser")
        if (hooks.userUpdateError) throw hooks.userUpdateError
        const u = state.users.find((x) => x.id === where.id && x.email === where.email)
        if (!u) return { count: 0 }
        u.email = data.email
        return { count: 1 }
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
        ops.push("audit")
        if (hooks.auditError) throw hooks.auditError
        state.audits.push(data)
        return {}
      },
    },
  }

  const db: MemberEmailVerificationDb = {
    async $transaction(fn) {
      hooks.beforeTransaction?.(state)
      const snapshot = structuredClone(state)
      try {
        return await fn(tx)
      } catch (e) {
        state.users = snapshot.users
        state.rows = snapshot.rows
        state.audits = snapshot.audits
        state.tokens = snapshot.tokens
        throw e
      }
    },
    memberEmailVerification: {
      async findUnique({ where }) {
        return view(state.rows.find((r) => matches(r, where, now)))
      },
      async upsert({ where, create, update }) {
        const existing = state.rows.find((r) => r.userId === where.userId)
        if (existing) {
          Object.assign(existing, update)
          return { id: existing.id }
        }
        const row: Row = { id: `v${nextId++}`, ...create }
        state.rows.push(row)
        return { id: row.id }
      },
      async update({ where, data }) {
        Object.assign(state.rows.find((r) => r.id === where.id)!, data)
        return {}
      },
      async updateMany({ where, data }) {
        const hit = state.rows.filter((r) => matches(r, where, now))
        for (const r of hit) Object.assign(r, data)
        return { count: hit.length }
      },
      deleteMany,
    },
    user: {
      async findUnique({ where }) {
        const u = state.users.find((x) => x.email === where.email)
        return u ? { id: u.id, workshopId: u.workshopId } : null
      },
    },
  }
  return { db, state, ops }
}

function fakeSend(ok = true) {
  const sent: SystemEmailParams[] = []
  const send = async (p: SystemEmailParams) => {
    sent.push(p)
    return { ok }
  }
  return { send, sent }
}

/** Ham token yalnız e-postada durur — test onu oradan okur. */
function tokenFrom(mail: SystemEmailParams): string {
  const m = mail.html.match(/\/confirm-email\/([A-Za-z0-9_-]+)/)
  if (!m) throw new Error("e-postada doğrulama bağlantısı yok")
  return m[1]
}

const ali: UserRow = { id: "u1", email: null, username: "ali", firstName: "Ali", workshopId: "w1", workshopName: "Usta Oto" }
const veli: UserRow = { id: "u2", email: null, username: "veli", firstName: null, workshopId: "w1", workshopName: "Usta Oto" }
const target = { id: "u1", email: null, firstName: "Ali", workshopId: "w1" }

async function requested(opts: { users?: UserRow[]; ok?: boolean; hooks?: Parameters<typeof fakeDb>[1] } = {}) {
  const fake = fakeDb({ users: opts.users ?? [ali, veli] }, opts.hooks)
  const mail = fakeSend(opts.ok ?? true)
  const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
  const result = await requestMemberEmailVerification(
    { user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1" },
    deps
  )
  return { ...fake, ...mail, deps, result }
}

describe("istek ve gönderim", () => {
  test("adres User.email'e yazılmaz; satır + e-posta, başarılı gönderim damgalanır", async () => {
    const { state, sent, result } = await requested()
    expect(result).toEqual({ status: "sent", delivered: true })
    expect(state.users.find((u) => u.id === "u1")!.email).toBeNull()
    expect(state.rows).toHaveLength(1)
    expect(state.rows[0].email).toBe("ali@ornek.com")
    expect(state.rows[0].previousEmail).toBeNull()
    expect(state.rows[0].lastSentAt).toBeInstanceOf(Date)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: "ali@ornek.com", templateKey: "member_email_verification", audience: "workshop" })
    // DB'de ham token değil özeti durur.
    expect(state.rows[0].tokenHash).toBe(hashMemberEmailToken(tokenFrom(sent[0])))
  })

  test("gönderim başarısızsa lastSentAt NULL kalır ve hemen yeniden gönderilebilir", async () => {
    const { state, result, deps } = await requested({ ok: false })
    expect(result).toEqual({ status: "sent", delivered: false })
    expect(state.rows[0].lastSentAt).toBeNull()
    const resend = await resendMemberEmailVerification("u1", "Usta Oto", deps)
    expect(resend).toMatchObject({ status: "sent", delivered: false })
  })

  test("gönderici fırlatırsa da teslim edilmedi sayılır, lastSentAt NULL", async () => {
    const fake = fakeDb({ users: [ali] })
    const result = await requestMemberEmailVerification(
      { user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1" },
      {
        db: fake.db,
        send: async () => {
          throw new Error("smtp down")
        },
      }
    )
    expect(result).toEqual({ status: "sent", delivered: false })
    expect(fake.state.rows[0].lastSentAt).toBeNull()
  })

  test("bekleme süresi yeniden gönderimi engeller; posta gitmez", async () => {
    const { deps, sent } = await requested()
    const resend = await resendMemberEmailVerification("u1", "Usta Oto", deps)
    expect(resend.status).toBe("cooldown")
    if (resend.status === "cooldown") {
      expect(resend.remainingMs).toBeGreaterThan(0)
      expect(resend.remainingMs).toBeLessThanOrEqual(RESET_RESEND_COOLDOWN_MS)
    }
    expect(sent).toHaveLength(1)
  })

  test("aynı adresle yeni istek de bekleme süresine takılır; farklı adres takılmaz", async () => {
    const { deps, sent, state } = await requested()
    const same = await requestMemberEmailVerification(
      { user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1" },
      deps
    )
    expect(same.status).toBe("cooldown")
    expect(sent).toHaveLength(1)
    const other = await requestMemberEmailVerification(
      { user: target, email: "ali2@ornek.com", workshopName: "Usta Oto", requestedById: "m1" },
      deps
    )
    expect(other).toEqual({ status: "sent", delivered: true })
    expect(state.rows).toHaveLength(1)
    expect(state.rows[0].email).toBe("ali2@ornek.com")
  })

  test("yeni token öncekini öldürür", async () => {
    const fake = fakeDb({ users: [ali] })
    const mail = fakeSend()
    const deps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ user: target, email: "a@ornek.com", workshopName: "Usta Oto", requestedById: "m1" }, deps)
    await requestMemberEmailVerification({ user: target, email: "b@ornek.com", workshopName: "Usta Oto", requestedById: "m1" }, deps)
    expect(await confirmMemberEmailVerification(tokenFrom(mail.sent[0]), deps)).toEqual({ status: "invalid" })
    expect((await confirmMemberEmailVerification(tokenFrom(mail.sent[1]), deps)).status).toBe("verified")
  })

  test("yeniden gönderimde kullanıcının e-postası değiştiyse satır silinir, posta gitmez", async () => {
    const { deps, sent, state } = await requested({ ok: false })
    state.users.find((u) => u.id === "u1")!.email = "destek@ornek.com"
    expect(await resendMemberEmailVerification("u1", "Usta Oto", deps)).toEqual({ status: "stale" })
    expect(state.rows).toHaveLength(0)
    expect(sent).toHaveLength(1)
  })

  test("yeniden gönderimde adres başka hesaba bağlandıysa satır silinir, posta gitmez", async () => {
    const { deps, sent, state } = await requested({ ok: false })
    state.users.find((u) => u.id === "u2")!.email = "ali@ornek.com"
    expect(await resendMemberEmailVerification("u1", "Usta Oto", deps)).toEqual({
      status: "email_taken",
      ownerWorkshopId: "w1",
    })
    expect(state.rows).toHaveLength(0)
    expect(sent).toHaveLength(1)
  })

  test("iptal satırı siler; ikinci iptal bir şey bulamaz", async () => {
    const { deps, state } = await requested()
    expect(await cancelMemberEmailVerification("u1", deps)).toEqual({ email: "ali@ornek.com" })
    expect(state.rows).toHaveLength(0)
    expect(await cancelMemberEmailVerification("u1", deps)).toEqual({ email: null })
  })
})

describe("onay", () => {
  test("transaction'ın ilk ifadesi Workshop kilidi: kilit → satır sil → kullanıcı → denetim", async () => {
    const { deps, sent, ops } = await requested()
    ops.length = 0
    expect((await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).status).toBe("verified")
    expect(ops[0]).toBe("lock:workshop:w1")
    expect(ops.slice(1, 4)).toEqual(["deleteRow", "updateUser", "deleteRow"])
    expect(ops.at(-1)).toBe("audit")
  })

  test("çözümlenemeyen token kilit almadan eskisi gibi invalid döner", async () => {
    const { deps, ops } = await requested()
    ops.length = 0
    expect(await confirmMemberEmailVerification("yok-boyle-bir-token", deps)).toEqual({ status: "invalid" })
    expect(ops).toEqual([])
  })

  test("adres User.email'e taşınır, satır silinir, denetim kaydı işlemin içinde yazılır", async () => {
    const { deps, sent, state } = await requested()
    const token = tokenFrom(sent[0])
    expect(await loadMemberEmailVerificationByToken(token, deps)).toEqual({
      state: "valid",
      email: "ali@ornek.com",
      workshopName: "Usta Oto",
      username: "ali",
      firstName: "Ali",
      replacesExisting: false,
    })
    expect(await confirmMemberEmailVerification(token, deps)).toEqual({
      status: "verified",
      userId: "u1",
      workshopId: "w1",
      email: "ali@ornek.com",
      previousEmail: null,
      selfInitiated: false,
    })
    expect(state.users.find((u) => u.id === "u1")!.email).toBe("ali@ornek.com")
    expect(state.rows).toHaveLength(0)
    expect(state.audits).toEqual([
      {
        workshopId: "w1",
        actorUserId: "u1",
        entityType: "User",
        entityId: "u1",
        action: "member_email_verified",
        metadataJson: JSON.stringify({ email: "ali@ornek.com", username: "ali" }),
      },
    ])
  })

  test("aynı token ikinci kez kullanılamaz", async () => {
    const { deps, sent, state } = await requested()
    const token = tokenFrom(sent[0])
    expect((await confirmMemberEmailVerification(token, deps)).status).toBe("verified")
    expect(await confirmMemberEmailVerification(token, deps)).toEqual({ status: "invalid" })
    expect(state.audits).toHaveLength(1)
  })

  test("bilinmeyen token geçersiz", async () => {
    const { deps } = await requested()
    expect(await confirmMemberEmailVerification("yok-boyle-bir-token-0000000000", deps)).toEqual({ status: "invalid" })
    expect(await loadMemberEmailVerificationByToken("yok-boyle-bir-token-0000000000", deps)).toEqual({
      state: "invalid",
    })
  })

  test("aynı adres için başka üyelerde bekleyen satırlar temizlenir", async () => {
    const { deps, sent, state } = await requested()
    state.rows.push({
      id: "v-veli",
      userId: "u2",
      email: "ali@ornek.com",
      previousEmail: null,
      tokenHash: "h-veli",
      expiresAt: memberEmailVerificationExpiry(),
      lastSentAt: null,
      selfInitiated: false,
    })
    state.rows.push({
      id: "v-baska",
      userId: "u2",
      email: "baska@ornek.com",
      previousEmail: null,
      tokenHash: "h-baska",
      expiresAt: memberEmailVerificationExpiry(),
      lastSentAt: null,
      selfInitiated: false,
    })
    expect((await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).status).toBe("verified")
    expect(state.rows.map((r) => r.id)).toEqual(["v-baska"])
  })

  test("istekten beri User.email değiştiyse stale: kullanıcıya ve denetime hiçbir şey yazılmaz", async () => {
    const { deps, sent, state } = await requested()
    state.users.find((u) => u.id === "u1")!.email = "destek@ornek.com"
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toEqual({ status: "stale" })
    expect(state.users.find((u) => u.id === "u1")!.email).toBe("destek@ornek.com")
    expect(state.audits).toEqual([])
    expect(state.rows).toHaveLength(0)
  })

  test("ön kontrolden sonra User.email değişirse (yarış) CAS yazmaz: stale, denetim yok", async () => {
    const { deps, sent, state } = await requested({
      hooks: {
        beforeTransaction: (s) => {
          s.users.find((u) => u.id === "u1")!.email = "destek@ornek.com"
        },
      },
    })
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toEqual({ status: "stale" })
    expect(state.users.find((u) => u.id === "u1")!.email).toBe("destek@ornek.com")
    expect(state.audits).toEqual([])
  })

  test("adres arada başka hesaba bağlandıysa (P2002) satır silinir, email_taken döner", async () => {
    const { deps, sent, state } = await requested({ hooks: { userUpdateError: P2002 } })
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toEqual({ status: "email_taken" })
    expect(state.users.find((u) => u.id === "u1")!.email).toBeNull()
    expect(state.rows).toHaveLength(0)
    expect(state.audits).toEqual([])
  })

  test("ön kontrolde adres başka hesaptaysa email_taken ve satır silinir", async () => {
    const { deps, sent, state } = await requested()
    state.users.find((u) => u.id === "u2")!.email = "ali@ornek.com"
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toEqual({ status: "email_taken" })
    expect(state.rows).toHaveLength(0)
  })

  test("süresi dolmuş bağlantı onaylanmaz; satır listede kalır (yeniden gönderilebilsin)", async () => {
    const { deps, sent, state } = await requested()
    state.rows[0].expiresAt = new Date(Date.now() - 1000)
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toEqual({ status: "expired" })
    expect(state.rows).toHaveLength(1)
    expect(state.users.find((u) => u.id === "u1")!.email).toBeNull()
  })

  test("denetim kaydı yazılamazsa adres de bağlanmaz (tek işlem)", async () => {
    const { deps, sent, state } = await requested({ hooks: { auditError: new Error("db down") } })
    await expect(confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).rejects.toThrow("db down")
    expect(state.users.find((u) => u.id === "u1")!.email).toBeNull()
    expect(state.rows).toHaveLength(1)
  })
})

describe("e-posta değiştirme (#1448)", () => {
  const ayse: UserRow = {
    id: "u3",
    email: "eski@ornek.com",
    username: null,
    firstName: "Ayşe",
    workshopId: "w1",
    workshopName: "Usta Oto",
  }
  const ayseTarget = { id: "u3", email: "eski@ornek.com", firstName: "Ayşe", workshopId: "w1" }
  const earlier = new Date(Date.now() - 60_000)

  async function changeRequested(opts: { ok?: boolean } = {}) {
    const fake = fakeDb({
      users: [ayse, ali],
      tokens: [
        { userId: "u3", usedAt: null },
        { userId: "u3", usedAt: earlier },
        { userId: "u1", usedAt: null },
      ],
    })
    const mail = fakeSend(opts.ok ?? true)
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    const result = await requestMemberEmailVerification(
      { user: ayseTarget, email: "yeni@ornek.com", workshopName: "Usta Oto", requestedById: "m1" },
      deps
    )
    return { ...fake, ...mail, deps, result }
  }

  test("istek mevcut adresi previousEmail olarak saklar; adres değişmez, posta değişiklik dilini taşır", async () => {
    const { state, sent, result } = await changeRequested()
    expect(result).toEqual({ status: "sent", delivered: true })
    expect(state.rows[0]).toMatchObject({ userId: "u3", email: "yeni@ornek.com", previousEmail: "eski@ornek.com" })
    expect(state.users.find((u) => u.id === "u3")!.email).toBe("eski@ornek.com")
    expect(sent[0].to).toBe("yeni@ornek.com")
    expect(sent[0].html).toContain("e-posta adresini bu adresle değiştirmek istiyor")
    // Eski adres yeni adrese giden postada açıklanmaz.
    expect(sent[0].html).not.toContain("eski@ornek.com")
  })

  test("yeniden gönderim de değişiklik dilini taşır", async () => {
    const { deps, sent } = await changeRequested({ ok: false })
    expect(await resendMemberEmailVerification("u3", "Usta Oto", deps)).toMatchObject({ status: "sent" })
    expect(sent[1].html).toContain("e-posta adresini bu adresle değiştirmek istiyor")
  })

  test("doğrulama sayfası değişikliği bildirir ama eski adresi açıklamaz", async () => {
    const { deps, sent } = await changeRequested()
    const view = await loadMemberEmailVerificationByToken(tokenFrom(sent[0]), deps)
    expect(view).toEqual({
      state: "valid",
      email: "yeni@ornek.com",
      workshopName: "Usta Oto",
      username: null,
      firstName: "Ayşe",
      replacesExisting: true,
    })
    expect(JSON.stringify(view)).not.toContain("eski@ornek.com")
  })

  test("onay adresi değiştirir, kullanılmamış sıfırlama bağlantılarını öldürür, denetime önceki adresi yazar", async () => {
    const { deps, sent, state } = await changeRequested()
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toMatchObject({
      status: "verified",
      userId: "u3",
      email: "yeni@ornek.com",
      previousEmail: "eski@ornek.com",
    })
    expect(state.users.find((u) => u.id === "u3")!.email).toBe("yeni@ornek.com")
    const [unused, used, other] = state.tokens
    expect(unused.usedAt).toBeInstanceOf(Date)
    // Kullanılmış bağlantının damgası ezilmez; başka üyeninkine dokunulmaz.
    expect(used.usedAt).toBe(earlier)
    expect(other.usedAt).toBeNull()
    expect(state.audits).toEqual([
      {
        workshopId: "w1",
        actorUserId: "u3",
        entityType: "User",
        entityId: "u3",
        action: "member_email_verified",
        metadataJson: JSON.stringify({ email: "yeni@ornek.com", previousEmail: "eski@ornek.com", username: null }),
      },
    ])
  })

  test("ilk eklemenin onayı sıfırlama bağlantılarına dokunmaz; denetim kaydı eskisiyle aynı", async () => {
    const fake = fakeDb({ users: [ali], tokens: [{ userId: "u1", usedAt: null }] })
    const mail = fakeSend()
    const deps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1" }, deps)
    expect(mail.sent[0].html).toContain("kullanıcı hesabınıza eklemek istiyor")
    expect((await confirmMemberEmailVerification(tokenFrom(mail.sent[0]), deps)).status).toBe("verified")
    expect(fake.state.tokens).toEqual([{ userId: "u1", usedAt: null }])
    expect(fake.state.audits[0].metadataJson).toBe(JSON.stringify({ email: "ali@ornek.com", username: "ali" }))
  })

  test("istekten beri adres değiştiyse stale: yazılmaz, bağlantılar ölmez", async () => {
    const { deps, sent, state } = await changeRequested()
    state.users.find((u) => u.id === "u3")!.email = "arada@ornek.com"
    expect(await confirmMemberEmailVerification(tokenFrom(sent[0]), deps)).toEqual({ status: "stale" })
    expect(state.users.find((u) => u.id === "u3")!.email).toBe("arada@ornek.com")
    expect(state.tokens[0].usedAt).toBeNull()
    expect(state.audits).toEqual([])
  })

  test("onay işlemi yarışta stale dönerse bağlantılar ölmez (CAS önce)", async () => {
    const fake = fakeDb(
      { users: [ayse], tokens: [{ userId: "u3", usedAt: null }] },
      {
        beforeTransaction: (s) => {
          s.users.find((u) => u.id === "u3")!.email = "arada@ornek.com"
        },
      }
    )
    const mail = fakeSend()
    const deps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ user: ayseTarget, email: "yeni@ornek.com", workshopName: "Usta Oto", requestedById: "m1" }, deps)
    expect(await confirmMemberEmailVerification(tokenFrom(mail.sent[0]), deps)).toEqual({ status: "stale" })
    expect(fake.state.tokens[0].usedAt).toBeNull()
  })
})

describe("başlatan tarafa göre e-posta metni (#1449)", () => {
  const SELF_INTRO = "kullanıcı hesabınıza bu e-posta adresini eklemek istediniz"
  const WORKSHOP_INTRO = "bu e-posta adresini BakimX'teki kullanıcı hesabınıza eklemek istiyor"

  test("varsayılan istek ve yeniden gönderim iş yeri metnini kullanır", async () => {
    const { sent, state, deps } = await requested()
    expect(sent[0].html).toContain(WORKSHOP_INTRO)
    // Bekleme süresini atla: yeniden gönderim de varsayılanla çağrılır.
    state.rows[0].lastSentAt = null
    await resendMemberEmailVerification("u1", "Usta Oto", deps)
    expect(sent).toHaveLength(2)
    expect(sent[1].html).toContain(WORKSHOP_INTRO)
    expect(sent[1].html).not.toContain(SELF_INTRO)
  })

  test("initiatedBy self istek ve yeniden gönderimde kullanıcının kendi isteği metnini kullanır", async () => {
    const fake = fakeDb({ users: [ali] })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    const result = await requestMemberEmailVerification(
      { user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1", initiatedBy: "self" },
      deps
    )
    expect(result).toEqual({ status: "sent", delivered: true })
    expect(mail.sent[0].html).toContain(SELF_INTRO)
    expect(mail.sent[0].html).not.toContain(WORKSHOP_INTRO)

    fake.state.rows[0].lastSentAt = null
    const resend = await resendMemberEmailVerification("u1", "Usta Oto", deps, { initiatedBy: "self" })
    expect(resend).toMatchObject({ status: "sent", delivered: true })
    expect(mail.sent).toHaveLength(2)
    expect(mail.sent[1].html).toContain(SELF_INTRO)
    expect(mail.sent[1].html).not.toContain(WORKSHOP_INTRO)
  })
})

describe("sahip bildirimi için selfInitiated (#1458)", () => {
  const selfReq = { user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1" }

  test("kendi isteği: onay selfInitiated döner ve denetim self: true taşır", async () => {
    const fake = fakeDb({ users: [ali] })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, initiatedBy: "self" }, deps)
    expect(fake.state.rows[0].selfInitiated).toBe(true)
    expect(await confirmMemberEmailVerification(tokenFrom(mail.sent[0]), deps)).toMatchObject({
      status: "verified",
      selfInitiated: true,
    })
    expect(fake.state.audits[0].metadataJson).toBe(
      JSON.stringify({ email: "ali@ornek.com", username: "ali", self: true })
    )
  })

  test("ekip paneli isteği kendi satırının üzerine yazarsa bayrak false olur", async () => {
    const fake = fakeDb({ users: [ali] })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, initiatedBy: "self" }, deps)
    await requestMemberEmailVerification({ ...selfReq, email: "baska@ornek.com" }, deps)
    expect(fake.state.rows[0].selfInitiated).toBe(false)
    expect(await confirmMemberEmailVerification(tokenFrom(mail.sent[1]), deps)).toMatchObject({
      status: "verified",
      selfInitiated: false,
    })
    expect(fake.state.audits[0].metadataJson).not.toContain("self")
  })

  test("yeniden gönderim bayrağı değiştirmez", async () => {
    const fake = fakeDb({ users: [ali] })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, initiatedBy: "self" }, deps)
    fake.state.rows[0].lastSentAt = null
    await resendMemberEmailVerification("u1", "Usta Oto", deps)
    expect(fake.state.rows[0].selfInitiated).toBe(true)
  })
})

describe("onayda isteyenin yetkisi yeniden denetlenir (#1484)", () => {
  const selfReq = { user: target, email: "ali@ornek.com", workshopName: "Usta Oto" }

  async function pendingByManager(users: UserRow[] = [ali]) {
    const fake = fakeDb({ users })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, requestedById: "m1" }, deps)
    return { ...fake, deps, token: tokenFrom(mail.sent[0]) }
  }

  test("istek requestedById'yi yazar; öz-istek kullanıcının kendisini yazar", async () => {
    const a = await pendingByManager()
    expect(a.state.rows[0].requestedById).toBe("m1")
    const fake = fakeDb({ users: [ali] })
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: fakeSend().send }
    await requestMemberEmailVerification({ ...selfReq, requestedById: "u1", initiatedBy: "self" }, deps)
    expect(fake.state.rows[0].requestedById).toBe("u1")
  })

  test("yetkili isteyen: onaylanır", async () => {
    const { deps, token, state } = await pendingByManager()
    expect((await confirmMemberEmailVerification(token, deps)).status).toBe("verified")
    expect(state.users.find((u) => u.id === "u1")!.email).toBe("ali@ornek.com")
  })

  test("hedef isteyenle eşit rütbeye terfi etti: revoked, satır silinir, yazım yok", async () => {
    const { deps, token, state } = await pendingByManager()
    state.users.find((u) => u.id === "u1")!.role = "manager"
    expect(await confirmMemberEmailVerification(token, deps)).toEqual({ status: "revoked" })
    expect(state.rows).toHaveLength(0)
    expect(state.users.find((u) => u.id === "u1")!.email).toBeNull()
    expect(state.audits).toHaveLength(0)
  })

  test("isteyen düşürüldü / pasiflendi / satırı silindi (null): revoked", async () => {
    for (const mutate of [
      (s: State) => (s.users.find((u) => u.id === "m1")!.role = "usta"),
      (s: State) => (s.users.find((u) => u.id === "m1")!.isActive = false),
      (s: State) => {
        s.users = s.users.filter((u) => u.id !== "m1")
      },
      (s: State) => {
        s.rows[0].requestedById = null
      },
    ]) {
      const { deps, token, state } = await pendingByManager()
      mutate(state)
      expect(await confirmMemberEmailVerification(token, deps)).toEqual({ status: "revoked" })
      expect(state.rows).toHaveLength(0)
      expect(state.users.find((u) => u.id === "u1")!.email).toBeNull()
    }
  })

  test("doğrulama sayfası da revoked gösterir ve yazmaz", async () => {
    const { deps, token, state } = await pendingByManager()
    state.users.find((u) => u.id === "m1")!.isActive = false
    expect(await loadMemberEmailVerificationByToken(token, deps)).toEqual({ state: "revoked" })
    expect(state.rows).toHaveLength(1)
  })

  const mgr = (s: State) => s.users.find((u) => u.id === "m1")!

  test("ekip izni team.manage içermeyen isteyen: revoked; içeren: onaylanır", async () => {
    const a = await pendingByManager()
    mgr(a.state).team = { workshopId: "w1", permissions: ["order.edit"] }
    expect(await confirmMemberEmailVerification(a.token, a.deps)).toEqual({ status: "revoked" })
    const b = await pendingByManager()
    mgr(b.state).team = { workshopId: "w1", permissions: ["team.manage"] }
    expect((await confirmMemberEmailVerification(b.token, b.deps)).status).toBe("verified")
  })

  test("şube değiştiren isteyen (User aynalaması başka atölye, aktif üyelik var): onaylanır", async () => {
    const { deps, token, state } = await pendingByManager()
    Object.assign(mgr(state), {
      workshopId: "w2",
      role: "owner",
      memberships: [{ workshopId: "w1", role: "manager", isActive: true }],
    })
    expect((await confirmMemberEmailVerification(token, deps)).status).toBe("verified")
  })

  test("hedef atölyedeki üyeliği düşürüldü ya da pasifleşti: revoked (aynalama owner olsa da)", async () => {
    for (const m of [
      { workshopId: "w1", role: "usta" as const, isActive: true },
      { workshopId: "w1", role: "manager" as const, isActive: false },
    ]) {
      const { deps, token, state } = await pendingByManager()
      Object.assign(mgr(state), { role: "owner", memberships: [m] })
      expect(await confirmMemberEmailVerification(token, deps)).toEqual({ status: "revoked" })
    }
  })

  test("hedef pasifse (başkası açmış): revoked; selfInitiated etkilenmez", async () => {
    const { deps, token, state } = await pendingByManager()
    state.users.find((u) => u.id === "u1")!.isActive = false
    expect(await confirmMemberEmailVerification(token, deps)).toEqual({ status: "revoked" })
    const fake = fakeDb({ users: [{ ...ali, isActive: false }] })
    const mail = fakeSend()
    const sdeps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, requestedById: "u1", initiatedBy: "self" }, sdeps)
    expect((await confirmMemberEmailVerification(tokenFrom(mail.sent[0]), sdeps)).status).toBe("verified")
  })

  test("yeniden gönderim de denetler: revoked → satır silinir, posta gitmez", async () => {
    const fake = fakeDb({ users: [ali] })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, requestedById: "m1" }, deps)
    fake.state.rows[0].lastSentAt = null
    mgr(fake.state).role = "usta"
    expect(await resendMemberEmailVerification("u1", "Usta Oto", deps)).toEqual({ status: "revoked" })
    expect(fake.state.rows).toHaveLength(0)
    expect(mail.sent).toHaveLength(1)
  })

  test("selfInitiated satır isteyen düşse/silinse de onaylanır", async () => {
    const fake = fakeDb({ users: [{ ...ali, role: "owner" }] })
    const mail = fakeSend()
    const deps: MemberEmailVerificationDeps = { db: fake.db, send: mail.send }
    await requestMemberEmailVerification({ ...selfReq, requestedById: "u1", initiatedBy: "self" }, deps)
    fake.state.rows[0].requestedById = null
    expect((await confirmMemberEmailVerification(tokenFrom(mail.sent[0]), deps)).status).toBe("verified")
  })
})

describe("kapsam: okuma ve yazım çağıranın kilitli işleminde (#1507)", () => {
  /** Yazımları ve gönderimi tek olay dizisine kaydeden sahte bağımlılıklar. */
  function recording(users: UserRow[] = [ali]) {
    const fake = fakeDb({ users })
    const events: string[] = []
    const m = fake.db.memberEmailVerification
    const wrap = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) =>
      async (...a: A): Promise<R> => {
        events.push(name)
        return fn(...a)
      }
    m.upsert = wrap("upsert", m.upsert.bind(m))
    m.update = wrap("update", m.update.bind(m))
    m.updateMany = wrap("markSent", m.updateMany.bind(m))
    m.deleteMany = wrap("delete", m.deleteMany.bind(m))
    const send = async (p: SystemEmailParams) => {
      events.push("send")
      sent.push(p)
      return { ok: true }
    }
    const sent: SystemEmailParams[] = []
    const scope: MemberEmailVerificationScope = async (run) => {
      events.push("scope-enter")
      const out = await run(fake.db)
      events.push("scope-exit")
      return out
    }
    const deps: MemberEmailVerificationDeps = { db: fake.db, send, scope }
    return { ...fake, events, sent, deps }
  }
  const denied: MemberEmailVerificationScope = async () => {
    throw new Error("Bu kullanıcıyı düzenleme yetkiniz yok.")
  }
  const req = { user: target, email: "ali@ornek.com", workshopName: "Usta Oto", requestedById: "m1" }

  test("istek: kapsam → yazım → kapsam çıkışı → gönderim → damga", async () => {
    const r = recording()
    expect(await requestMemberEmailVerification(req, r.deps)).toEqual({ status: "sent", delivered: true })
    expect(r.events).toEqual(["scope-enter", "upsert", "scope-exit", "send", "markSent"])
  })

  test("kapsam fırlatırsa (rütbe düştü) satır yazılmaz, posta gitmez", async () => {
    const r = recording()
    await expect(requestMemberEmailVerification(req, { ...r.deps, scope: denied })).rejects.toThrow()
    expect(r.state.rows).toHaveLength(0)
    expect(r.sent).toHaveLength(0)
  })

  test("yeniden gönderim: token yazımı kapsamda, gönderim sonra; reddedilen kapsam göndermez", async () => {
    const r = recording()
    await requestMemberEmailVerification(req, r.deps)
    r.state.rows[0].lastSentAt = null
    r.events.length = 0
    expect(await resendMemberEmailVerification("u1", "Usta Oto", r.deps)).toMatchObject({ status: "sent" })
    expect(r.events).toEqual(["scope-enter", "update", "scope-exit", "send", "markSent"])

    r.state.rows[0].lastSentAt = null
    const tokenHash = r.state.rows[0].tokenHash
    r.events.length = 0
    await expect(resendMemberEmailVerification("u1", "Usta Oto", { ...r.deps, scope: denied })).rejects.toThrow()
    expect(r.events).toEqual([])
    expect(r.state.rows[0].tokenHash).toBe(tokenHash)
  })

  test("yeniden gönderim: stale ve email_taken silmeleri kapsamın içinde", async () => {
    const stale = recording()
    await requestMemberEmailVerification(req, stale.deps)
    stale.state.rows[0].lastSentAt = null
    stale.state.users.find((u) => u.id === "u1")!.email = "destek@ornek.com"
    stale.events.length = 0
    expect(await resendMemberEmailVerification("u1", "Usta Oto", stale.deps)).toEqual({ status: "stale" })
    expect(stale.events).toEqual(["scope-enter", "delete", "scope-exit"])

    const taken = recording([ali, veli])
    await requestMemberEmailVerification(req, taken.deps)
    taken.state.rows[0].lastSentAt = null
    taken.state.users.find((u) => u.id === "u2")!.email = "ali@ornek.com"
    taken.events.length = 0
    expect((await resendMemberEmailVerification("u1", "Usta Oto", taken.deps)).status).toBe("email_taken")
    expect(taken.events).toEqual(["scope-enter", "delete", "scope-exit"])
  })

  test("iptal kapsamın içinde siler; reddedilen kapsam silmez", async () => {
    const r = recording()
    await requestMemberEmailVerification(req, r.deps)
    await expect(cancelMemberEmailVerification("u1", { ...r.deps, scope: denied })).rejects.toThrow()
    expect(r.state.rows).toHaveLength(1)
    r.events.length = 0
    expect(await cancelMemberEmailVerification("u1", r.deps)).toEqual({ email: "ali@ornek.com" })
    expect(r.events).toEqual(["scope-enter", "delete", "scope-exit"])
  })
})
