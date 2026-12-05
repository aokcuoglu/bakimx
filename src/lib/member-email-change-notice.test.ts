import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import {
  changeNoticeAfterVerified,
  MEMBER_EMAIL_CHANGE_NOTICE_AUDIT_ACTION,
  sendMemberEmailChangeNotice,
  type MemberEmailChangeNoticeDb,
} from "./member-email-change-notice"

/**
 * #1448 / #1456 — eski adrese bildirim, `@/lib/db` sahtelenmeden
 * (repo-guardrails §7): veritabanı ve gönderici `deps` ile verilir.
 */

type Audit = Parameters<MemberEmailChangeNoticeDb["auditLog"]["create"]>[0]["data"]

function fakeDb(opts: { auditError?: unknown; readError?: unknown } = {}) {
  const audits: Audit[] = []
  const db: MemberEmailChangeNoticeDb = {
    workshop: {
      async findUnique() {
        if (opts.readError) throw opts.readError
        return { name: "Usta & Oto" }
      },
    },
    user: {
      async findUnique() {
        return { firstName: "Ayşe" }
      },
    },
    auditLog: {
      async create({ data }) {
        if (opts.auditError) throw opts.auditError
        audits.push(data)
        return {}
      },
    },
  }
  return { db, audits }
}

function fakeEmail(success = true) {
  const sent: { to: string; subject: string; html: string }[] = []
  const logs: SystemEmailLogEntry[] = []
  return {
    sent,
    logs,
    deps: {
      send: async (to: string, subject: string, html: string) => {
        sent.push({ to, subject, html })
        return success ? { success: true } : { success: false, error: "smtp down" }
      },
      log: async (entry: SystemEmailLogEntry) => {
        logs.push(entry)
      },
    },
  }
}

const base = { to: "eski@ornek.com", workshopId: "w1", targetUserId: "u3", actorUserId: "u3" }

let errorSpy: ReturnType<typeof spyOn>
beforeEach(() => {
  errorSpy = spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  errorSpy.mockRestore()
})

describe("sendMemberEmailChangeNotice (#1448)", () => {
  test("değişiklik: eski adrese gider, yeni adres yazılmaz, kayıt iş yerine görünür, denetim sent:true", async () => {
    const { db, audits } = fakeDb()
    const mail = fakeEmail()
    expect(await sendMemberEmailChangeNotice({ ...base, kind: "changed" }, { db, email: mail.deps })).toEqual({
      sent: true,
    })
    expect(mail.sent).toHaveLength(1)
    expect(mail.sent[0].to).toBe("eski@ornek.com")
    expect(mail.sent[0].subject).toBe("BakimX — hesabınızın e-posta adresi değiştirildi")
    expect(mail.sent[0].html).toContain("hesabınızın e-posta adresi değiştirildi")
    expect(mail.sent[0].html).toContain("Usta &amp; Oto")
    expect(mail.sent[0].html).toContain("Merhaba Ayşe,")
    expect(mail.sent[0].html).toContain("iş yerinizin yöneticisiyle hemen iletişime geçin")
    expect(mail.logs).toEqual([
      expect.objectContaining({
        recipient: "eski@ornek.com",
        templateKey: "member_email_change_notice",
        internal: false,
        status: "sent",
      }),
    ])
    expect(audits).toEqual([
      {
        workshopId: "w1",
        actorUserId: "u3",
        entityType: "User",
        entityId: "u3",
        action: MEMBER_EMAIL_CHANGE_NOTICE_AUDIT_ACTION,
        metadataJson: JSON.stringify({ targetUserId: "u3", kind: "changed", sent: true }),
      },
    ])
    expect(MEMBER_EMAIL_CHANGE_NOTICE_AUDIT_ACTION).toBe("member_email_change_notice")
  })

  test("kaldırma: kaldırılan adrese kaldırma dili gider, denetimde kind removed ve işlemi yapan", async () => {
    const { db, audits } = fakeDb()
    const mail = fakeEmail()
    await sendMemberEmailChangeNotice({ ...base, kind: "removed", actorUserId: "owner-1" }, { db, email: mail.deps })
    expect(mail.sent[0].to).toBe("eski@ornek.com")
    expect(mail.sent[0].subject).toBe("BakimX — e-posta adresiniz hesabınızdan kaldırıldı")
    expect(mail.sent[0].html).toContain("bu e-posta adresi kaldırıldı")
    expect(mail.sent[0].html).not.toContain("değiştirildi")
    expect(audits[0]).toMatchObject({
      actorUserId: "owner-1",
      metadataJson: JSON.stringify({ targetUserId: "u3", kind: "removed", sent: true }),
    })
  })

  test("gönderim başarısızsa fırlatmaz, denetime sent:false yazılır ve loglanır", async () => {
    const { db, audits } = fakeDb()
    const mail = fakeEmail(false)
    expect(await sendMemberEmailChangeNotice({ ...base, kind: "changed" }, { db, email: mail.deps })).toEqual({
      sent: false,
    })
    expect(audits[0].metadataJson).toBe(JSON.stringify({ targetUserId: "u3", kind: "changed", sent: false }))
    expect(mail.logs[0].status).toBe("failed")
    expect(errorSpy).toHaveBeenCalled()
  })

  test("okuma hatası da fırlamaz; gönderim yapılmaz, denetim sent:false", async () => {
    const { db, audits } = fakeDb({ readError: new Error("db down") })
    const mail = fakeEmail()
    expect(await sendMemberEmailChangeNotice({ ...base, kind: "removed" }, { db, email: mail.deps })).toEqual({
      sent: false,
    })
    expect(mail.sent).toHaveLength(0)
    expect(audits[0].metadataJson).toBe(JSON.stringify({ targetUserId: "u3", kind: "removed", sent: false }))
  })

  test("denetim yazılamazsa da fırlamaz; gönderim sonucu döner", async () => {
    const { db } = fakeDb({ auditError: new Error("db down") })
    const mail = fakeEmail()
    expect(await sendMemberEmailChangeNotice({ ...base, kind: "changed" }, { db, email: mail.deps })).toEqual({
      sent: true,
    })
    expect(errorSpy).toHaveBeenCalled()
  })
})

describe("changeNoticeAfterVerified (#1448)", () => {
  test("ilk eklemede (previousEmail null) bildirim yok", () => {
    expect(changeNoticeAfterVerified({ userId: "u1", workshopId: "w1", previousEmail: null })).toBeNull()
  })

  test("değişiklikte eski adrese, aktör üyenin kendisi", () => {
    expect(changeNoticeAfterVerified({ userId: "u3", workshopId: "w1", previousEmail: "eski@ornek.com" })).toEqual({
      kind: "changed",
      to: "eski@ornek.com",
      workshopId: "w1",
      targetUserId: "u3",
      actorUserId: "u3",
    })
  })
})
