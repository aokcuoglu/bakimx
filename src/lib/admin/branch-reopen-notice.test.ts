import { expect, test } from "bun:test"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import { BRANCH_REOPEN_NOTICE_REASONS, notifyBranchReopened, type BranchReopenNoticeDb } from "./branch-reopen-notice"

function db(owner: string | null, workshopEmail: string | null): BranchReopenNoticeDb {
  return {
    workshopMembership: { findMany: async () => (owner ? [{ user: { email: owner, firstName: null } }] : []) },
    user: { findFirst: async () => null },
    workshop: { findUnique: async () => ({ name: "Usta Oto", email: workshopEmail }) },
  }
}

function deps(success = true) {
  const sent: { to: string; subject: string; html: string }[] = []
  const logs: SystemEmailLogEntry[] = []
  return {
    sent,
    logs,
    deps: {
      send: async (to: string, subject: string, html: string) => {
        sent.push({ to, subject, html })
        return success ? { success: true, providerId: "p1" } : { success: false, error: "smtp down" }
      },
      log: async (e: SystemEmailLogEntry) => {
        logs.push(e)
      },
    },
  }
}

const input = { accountWorkshopId: "w1", branchName: "Kadıköy" }

test("sahibe gönderir ve kiracıya görünür kayıt yazar (#1216)", async () => {
  const d = deps()
  const r = await notifyBranchReopened(db("sahip@x.com", "atolye@x.com"), input, d.deps)
  expect(r).toEqual({ notified: true })
  expect(d.sent[0].to).toBe("sahip@x.com")
  expect(d.sent[0].html).toContain("Kadıköy")
  expect(d.logs[0]).toMatchObject({ workshopId: "w1", templateKey: "branch_reopened", internal: false, status: "sent" })
})

test("sahibin e-postası yoksa atölye e-postasına düşer", async () => {
  const d = deps()
  await notifyBranchReopened(db(null, "atolye@x.com"), input, d.deps)
  expect(d.sent[0].to).toBe("atolye@x.com")
})

test("alıcı yoksa göndermez", async () => {
  const d = deps()
  expect(await notifyBranchReopened(db(null, null), input, d.deps)).toEqual({ notified: false, reason: "no_recipient" })
  expect(d.sent).toHaveLength(0)
})

test("gönderim hatası fırlatmaz, sonuç olarak döner", async () => {
  const d = deps(false)
  expect(await notifyBranchReopened(db("sahip@x.com", null), input, d.deps)).toEqual({
    notified: false,
    reason: "send_failed",
    error: "smtp down",
  })
})

test("bildirilemeyen nedenler 'sahibe ayrıca haber verin' içerir", () => {
  expect(BRANCH_REOPEN_NOTICE_REASONS.no_recipient).toContain("sahibe ayrıca haber verin")
  expect(BRANCH_REOPEN_NOTICE_REASONS.send_failed).toContain("sahibe ayrıca haber verin")
})
