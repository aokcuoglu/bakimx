import { expect, test } from "bun:test"
import { MEMBER_EMAIL_ALREADY_SET } from "@/lib/member-email-rules"
import { ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT, ADMIN_MEMBER_EMAIL_SAME_WORKSHOP } from "./member-email"
import { writeAdminMemberEmail, type AdminMemberEmailWriteDb, type AdminMemberEmailWriteTx } from "./member-email-write"

type Audit = Parameters<AdminMemberEmailWriteTx["auditLog"]["create"]>[0]["data"]

/**
 * Sahte işlem: yazımlar önce tampona gider, geri çağrı fırlatırsa atılır —
 * gerçek `$transaction` gibi ya hep ya hiç.
 */
function fakeDb(opts: { count?: number; updateError?: unknown; auditError?: unknown; owner?: { workshopId: string } | null }) {
  const committed = { emails: [] as string[], audits: [] as Audit[], verificationDeletes: [] as string[] }
  const db: AdminMemberEmailWriteDb = {
    async $transaction(fn) {
      const pending = { emails: [] as string[], audits: [] as Audit[], verificationDeletes: [] as string[] }
      const tx: AdminMemberEmailWriteTx = {
        user: {
          async updateMany(args) {
            if (opts.updateError) throw opts.updateError
            const count = opts.count ?? 1
            if (count > 0) pending.emails.push(args.data.email)
            return { count }
          },
        },
        memberEmailVerification: {
          async deleteMany(args) {
            pending.verificationDeletes.push(args.where.userId)
            return { count: 1 }
          },
        },
        auditLog: {
          async create(args) {
            if (opts.auditError) throw opts.auditError
            pending.audits.push(args.data)
            return {}
          },
        },
      }
      const result = await fn(tx)
      committed.emails.push(...pending.emails)
      committed.audits.push(...pending.audits)
      committed.verificationDeletes.push(...pending.verificationDeletes)
      return result
    },
    user: { findUnique: async () => opts.owner ?? null },
  }
  return { db, committed }
}

const input = { workshopId: "w1", userId: "u1", actorUserId: "admin-1", email: "ali@x.com", username: "ali" }
const p2002 = Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["email"] } })

test("başarılı yazım adresi ve denetim kaydını birlikte işler (#1450)", async () => {
  const { db, committed } = fakeDb({})
  expect(await writeAdminMemberEmail(db, input)).toEqual({ ok: true })
  expect(committed.emails).toEqual(["ali@x.com"])
  expect(committed.audits).toEqual([
    {
      workshopId: "w1",
      actorUserId: "admin-1",
      entityType: "User",
      entityId: "u1",
      action: "workshop_user_email_added",
      metadataJson: JSON.stringify({ targetUserId: "u1", email: "ali@x.com", username: "ali" }),
    },
  ])
})

test("adres arada dolduysa (count 0) yazılmaz, denetim kaydı da yok", async () => {
  const { db, committed } = fakeDb({ count: 0 })
  expect(await writeAdminMemberEmail(db, input)).toEqual({ ok: false, error: MEMBER_EMAIL_ALREADY_SET })
  expect(committed.emails).toEqual([])
  expect(committed.audits).toEqual([])
  expect(committed.verificationDeletes).toEqual([])
})

test("başarılı yazım hedefin bekleyen e-posta doğrulamasını aynı işlemde siler (#1447)", async () => {
  const { db, committed } = fakeDb({})
  expect(await writeAdminMemberEmail(db, input)).toEqual({ ok: true })
  expect(committed.verificationDeletes).toEqual(["u1"])
})

test("denetim kaydı düşerse doğrulama silme de geri alınır (#1447)", async () => {
  const { db, committed } = fakeDb({ auditError: new Error("db down") })
  await expect(writeAdminMemberEmail(db, input)).rejects.toThrow("db down")
  expect(committed.verificationDeletes).toEqual([])
})

test("P2002: adres başka iş yerinde → genel mesaj, kimlik sızmaz", async () => {
  const { db, committed } = fakeDb({ updateError: p2002, owner: { workshopId: "w-other" } })
  const r = await writeAdminMemberEmail(db, input)
  expect(r).toEqual({ ok: false, error: ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT })
  expect(JSON.stringify(r)).not.toContain("w-other")
  expect(committed.audits).toEqual([])
})

test("P2002: adres bu iş yerinde → aynı iş yeri mesajı; sahip okunamazsa genel mesaj", async () => {
  expect(await writeAdminMemberEmail(fakeDb({ updateError: p2002, owner: { workshopId: "w1" } }).db, input)).toEqual({
    ok: false,
    error: ADMIN_MEMBER_EMAIL_SAME_WORKSHOP,
  })
  expect(await writeAdminMemberEmail(fakeDb({ updateError: p2002, owner: null }).db, input)).toEqual({
    ok: false,
    error: ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT,
  })
})

test("denetim kaydı yazılamazsa adres de işlenmez ve hata fırlar", async () => {
  const { db, committed } = fakeDb({ auditError: new Error("db down") })
  await expect(writeAdminMemberEmail(db, input)).rejects.toThrow("db down")
  expect(committed.emails).toEqual([])
})

test("e-posta dışı hata yutulmaz", async () => {
  const other = Object.assign(new Error("boom"), { code: "P2002", meta: { target: ["username"] } })
  await expect(writeAdminMemberEmail(fakeDb({ updateError: other }).db, input)).rejects.toThrow("boom")
})
