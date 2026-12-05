import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import {
  MEMBER_EMAIL_SELF_ADDED_NOTICE_AUDIT_ACTION,
  ownerNoticeAfterVerified,
  sendMemberEmailSelfAddedNotice,
  type MemberEmailSelfAddedNoticeDb,
} from "./member-email-self-added-notice"

/** #1458 — sahip bildirimi; `@/lib/db` sahtelenmeden, her şey `deps` ile. */

type Audit = Parameters<MemberEmailSelfAddedNoticeDb["auditLog"]["create"]>[0]["data"]
type Owner = { id: string; email: string | null }

function fakeDb(opts: { owners?: Owner[]; readError?: unknown; auditError?: unknown } = {}) {
  const audits: Audit[] = []
  let auditAttempts = 0
  const owners = opts.owners ?? [
    { id: "o1", email: "Sahip@x.com" },
    { id: "u3", email: "ali@x.com" },
    { id: "o2", email: "ortak@x.com" },
  ]
  const db: MemberEmailSelfAddedNoticeDb = {
    workshop: {
      findUnique: async () => {
        if (opts.readError) throw opts.readError
        return { name: "Usta Oto", email: null }
      },
    },
    workshopMembership: { findMany: async () => [] },
    user: {
      findMany: async () => owners,
      findUnique: async () => ({ firstName: "Ali", lastName: "Usta", username: "ali" }),
    },
    auditLog: {
      async create({ data }) {
        auditAttempts++
        if (opts.auditError) throw opts.auditError
        audits.push(data)
        return {}
      },
    },
  }
  return { db, audits, attempts: () => auditAttempts }
}

function fakeEmail(failFor: string[] = []) {
  const sent: { to: string; subject: string; html: string }[] = []
  const logs: SystemEmailLogEntry[] = []
  return {
    sent,
    logs,
    deps: {
      send: async (to: string, subject: string, html: string) => {
        sent.push({ to, subject, html })
        return failFor.includes(to) ? { success: false, error: "smtp down" } : { success: true }
      },
      log: async (entry: SystemEmailLogEntry) => {
        logs.push(entry)
      },
    },
  }
}

const input = { workshopId: "w1", userId: "u3", email: "ali@x.com" }

let errorSpy: ReturnType<typeof spyOn>
beforeEach(() => {
  errorSpy = spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => {
  errorSpy.mockRestore()
})

describe("ownerNoticeAfterVerified", () => {
  test("kendi isteği değilse null", () => {
    expect(ownerNoticeAfterVerified({ userId: "u3", workshopId: "w1", email: "a@x.com", selfInitiated: false })).toBeNull()
  })
  test("kendi isteğiyse girdiyi üretir", () => {
    expect(ownerNoticeAfterVerified({ userId: "u3", workshopId: "w1", email: "a@x.com", selfInitiated: true })).toEqual({
      workshopId: "w1",
      userId: "u3",
      email: "a@x.com",
    })
  })
})

describe("sendMemberEmailSelfAddedNotice", () => {
  test("tüm sahiplere gider, üye hariç; şablon, iç kayıt değil, denetim satırı", async () => {
    const f = fakeDb()
    const m = fakeEmail()
    const r = await sendMemberEmailSelfAddedNotice(input, { db: f.db, email: m.deps })
    expect(r).toEqual({ recipients: 2, sent: 2 })
    expect(m.sent.map((x) => x.to).sort()).toEqual(["ortak@x.com", "sahip@x.com"])
    expect(m.sent[0].html).toContain("Ali Usta")
    expect(m.logs[0]).toMatchObject({ templateKey: "member_email_self_added", internal: false, workshopId: "w1" })
    expect(f.audits).toEqual([
      {
        workshopId: "w1",
        actorUserId: "u3",
        entityType: "User",
        entityId: "u3",
        action: MEMBER_EMAIL_SELF_ADDED_NOTICE_AUDIT_ACTION,
        metadataJson: JSON.stringify({ targetUserId: "u3", recipients: 2, sent: 2 }),
      },
    ])
    expect(errorSpy).not.toHaveBeenCalled()
  })

  test("gönderim hatası fırlatmaz, sayılara yansır ve loglanır", async () => {
    const f = fakeDb()
    const r = await sendMemberEmailSelfAddedNotice(input, { db: f.db, email: fakeEmail(["ortak@x.com"]).deps })
    expect(r).toEqual({ recipients: 2, sent: 1 })
    expect(JSON.parse(f.audits[0].metadataJson)).toEqual({ targetUserId: "u3", recipients: 2, sent: 1 })
    expect(errorSpy).toHaveBeenCalled()
  })

  test("okuma hatası fırlatmaz; denetim yine denenir", async () => {
    const f = fakeDb({ readError: new Error("db down") })
    const r = await sendMemberEmailSelfAddedNotice(input, { db: f.db, email: fakeEmail().deps })
    expect(r).toEqual({ recipients: 0, sent: 0 })
    expect(f.attempts()).toBe(1)
    expect(JSON.parse(f.audits[0].metadataJson)).toMatchObject({ recipients: 0, sent: 0 })
  })

  test("denetim hatası yutulur", async () => {
    const f = fakeDb({ auditError: new Error("audit down") })
    const r = await sendMemberEmailSelfAddedNotice(input, { db: f.db, email: fakeEmail().deps })
    expect(r).toEqual({ recipients: 2, sent: 2 })
    expect(errorSpy).toHaveBeenCalled()
  })
})
