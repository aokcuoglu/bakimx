import { expect, test } from "bun:test"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import {
  notifyOwnersMemberEmailAdded,
  notifyOwnersMemberEmailChanged,
  notifyOwnersMemberEmailRemoved,
  resolveOwnerNoticeRecipients,
  sendOwnerMemberEmailNotice,
  type MemberEmailNoticeDb,
} from "./member-email-notice"

type Owner = { id: string; email: string | null }

function db(opts: { members?: Owner[]; home?: Owner[]; workshopEmail?: string | null; missing?: boolean }): MemberEmailNoticeDb {
  return {
    workshop: {
      findUnique: async () => (opts.missing ? null : { name: "Usta Oto", email: opts.workshopEmail ?? null }),
    },
    workshopMembership: { findMany: async () => (opts.members ?? []).map((user) => ({ user })) },
    user: { findMany: async () => opts.home ?? [] },
  }
}

function deps(failFor: string[] = []) {
  const sent: string[] = []
  const logs: SystemEmailLogEntry[] = []
  return {
    sent,
    logs,
    deps: {
      send: async (to: string) => {
        sent.push(to)
        return failFor.includes(to) ? { success: false, error: "smtp down" } : { success: true, providerId: "p1" }
      },
      log: async (e: SystemEmailLogEntry) => {
        logs.push(e)
      },
    },
  }
}

const input = { workshopId: "w1", targetUserId: "u-target", memberLabel: "Ali Usta", email: "ali@x.com" }

test("tüm etkin sahiplere gider; aynı adres bir kez, hedef kullanıcı hariç (#1450)", async () => {
  const d = deps()
  const r = await notifyOwnersMemberEmailAdded(
    db({
      members: [{ id: "o1", email: "Sahip@x.com" }, { id: "u-target", email: "ali@x.com" }],
      home: [{ id: "o1", email: "sahip@x.com" }, { id: "o2", email: "ortak@x.com" }],
      workshopEmail: "atolye@x.com",
    }),
    input,
    d.deps,
  )
  expect(d.sent.sort()).toEqual(["ortak@x.com", "sahip@x.com"])
  expect(r).toEqual({ recipients: 2, sent: 2 })
  expect(d.logs[0]).toMatchObject({
    workshopId: "w1",
    templateKey: "member_email_added_by_support",
    internal: false,
    status: "sent",
  })
})

test("sahip adresi yoksa iş yerinin e-postasına düşer", async () => {
  const d = deps()
  await notifyOwnersMemberEmailAdded(db({ workshopEmail: "atolye@x.com" }), input, d.deps)
  expect(d.sent).toEqual(["atolye@x.com"])
})

test("iş yeri e-postası eklenen adresin kendisiyse ona gönderilmez", async () => {
  const d = deps()
  const r = await notifyOwnersMemberEmailAdded(db({ workshopEmail: "ALI@x.com" }), input, d.deps)
  expect(d.sent).toEqual([])
  expect(r).toEqual({ recipients: 0, sent: 0 })
})

test("gönderim hatası fırlatmaz, sayıya yansır", async () => {
  const d = deps(["ortak@x.com"])
  const r = await notifyOwnersMemberEmailAdded(
    db({ home: [{ id: "o1", email: "sahip@x.com" }, { id: "o2", email: "ortak@x.com" }] }),
    input,
    d.deps,
  )
  expect(r).toEqual({ recipients: 2, sent: 1 })
  expect(d.logs.map((l) => l.status).sort()).toEqual(["failed", "sent"])
})

test("iş yeri yoksa göndermez", async () => {
  const d = deps()
  const r = await notifyOwnersMemberEmailAdded(db({ missing: true, home: [{ id: "o1", email: "s@x.com" }] }), input, d.deps)
  expect(r).toEqual({ recipients: 0, sent: 0 })
  expect(d.sent).toEqual([])
})

test("resolveOwnerNoticeRecipients: iş yeri yoksa null (#1458)", async () => {
  expect(await resolveOwnerNoticeRecipients(db({ missing: true }), { workshopId: "w1", excludeUserId: "x" })).toBeNull()
})

test("resolveOwnerNoticeRecipients: çoklu excludeEmails iş yeri yedeğini de eler", async () => {
  const none = await resolveOwnerNoticeRecipients(db({ workshopEmail: "Eski@x.com" }), {
    workshopId: "w1",
    excludeUserId: "x",
    excludeEmails: ["yeni@x.com", "ESKI@x.com"],
  })
  expect(none).toEqual({ workshopName: "Usta Oto", recipients: [] })
  const some = await resolveOwnerNoticeRecipients(db({ workshopEmail: "atolye@x.com" }), {
    workshopId: "w1",
    excludeUserId: "x",
    excludeEmails: ["yeni@x.com", "eski@x.com"],
  })
  expect(some?.recipients).toEqual(["atolye@x.com"])
})

test("sendOwnerMemberEmailNotice: özel templateKey kullanır, build'e iş yeri adını verir", async () => {
  const d = deps()
  const r = await sendOwnerMemberEmailNotice(
    db({ home: [{ id: "o1", email: "sahip@x.com" }] }),
    {
      workshopId: "w1",
      excludeUserId: "u",
      templateKey: "ozel_sablon",
      build: ({ workshopName }) => ({ subject: `Konu ${workshopName}`, html: `<p>${workshopName}</p>` }),
    },
    d.deps,
  )
  expect(r).toEqual({ recipients: 1, sent: 1 })
  expect(d.logs[0]).toMatchObject({ templateKey: "ozel_sablon", internal: false })
  expect(d.sent).toEqual(["sahip@x.com"])
})

test("değiştirme bildirimi: eski/yeni adresli sahipler ve hedef alıcı değil (büyük/küçük harf fark etmez), şablon anahtarı doğru (#1459)", async () => {
  const d = deps()
  const r = await notifyOwnersMemberEmailChanged(
    db({
      members: [{ id: "u-target", email: "hedef@x.com" }],
      home: [
        { id: "o1", email: "sahip@x.com" },
        { id: "o2", email: "Eski@x.com" },
        { id: "o3", email: "yeni@x.com" },
      ],
    }),
    {
      workshopId: "w1",
      targetUserId: "u-target",
      memberLabel: "Ali Usta",
      previousEmail: "eski@x.com",
      email: "yeni@x.com",
      hasUsername: true,
    },
    d.deps,
  )
  expect(d.sent).toEqual(["sahip@x.com"])
  expect(d.sent).not.toContain("eski@x.com")
  expect(d.sent).not.toContain("yeni@x.com")
  expect(d.sent).not.toContain("hedef@x.com")
  expect(r).toEqual({ recipients: 1, sent: 1 })
  expect(d.logs[0]).toMatchObject({ templateKey: "member_email_changed_by_support", internal: false })
})

test("değiştirme bildirimi: iş yeri yedeği eski ya da yeni adresle aynıysa bastırılır", async () => {
  const d = deps()
  const r = await notifyOwnersMemberEmailChanged(
    db({ workshopEmail: "ESKI@x.com" }),
    { workshopId: "w1", targetUserId: "t", memberLabel: "Ali", previousEmail: "eski@x.com", email: "yeni@x.com", hasUsername: true },
    d.deps,
  )
  expect(r).toEqual({ recipients: 0, sent: 0 })
  expect(d.sent).toEqual([])
})

test("kaldırma bildirimi: eski adres hariç, şablon anahtarı doğru (#1459)", async () => {
  const d = deps()
  const r = await notifyOwnersMemberEmailRemoved(
    db({ workshopEmail: "eski@x.com" }),
    { workshopId: "w1", targetUserId: "t", memberLabel: "Ali", previousEmail: "eski@x.com" },
    d.deps,
  )
  expect(r).toEqual({ recipients: 0, sent: 0 })
  const d2 = deps()
  await notifyOwnersMemberEmailRemoved(
    db({ home: [{ id: "o1", email: "sahip@x.com" }] }),
    { workshopId: "w1", targetUserId: "t", memberLabel: "Ali", previousEmail: "eski@x.com" },
    d2.deps,
  )
  expect(d2.logs[0]).toMatchObject({ templateKey: "member_email_removed_by_support" })
})
