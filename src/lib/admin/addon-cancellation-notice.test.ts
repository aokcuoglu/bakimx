import { expect, test } from "bun:test"
import type { SystemEmailLogEntry } from "@/lib/emails/send-system-email"
import { CANCELLATION_NOTICE_REASONS, notifyAddonCancellationCleared, type CancellationNoticeDb } from "./addon-cancellation-notice"

const row = { key: "vinLookup" as const, name: "Şaseden parça", effectiveQuantity: 1, effectiveAt: new Date("2026-12-01T00:00:00.000Z") }

function db(owner: string | null, workshopEmail: string | null): CancellationNoticeDb {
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

test("e-postası olan sahibe gönderir ve kiracıya görünür kayıt yazar", async () => {
  const d = deps()
  const r = await notifyAddonCancellationCleared(db("sahip@x.com", "atolye@x.com"), { accountWorkshopId: "w1", row }, d.deps)
  expect(r).toEqual({ notified: true })
  expect(d.sent[0].to).toBe("sahip@x.com")
  expect(d.logs[0]).toMatchObject({ workshopId: "w1", templateKey: "addon_cancellation_cleared", internal: false, status: "sent" })
})

test("sahibin e-postası yoksa atölye e-postasına düşer", async () => {
  const d = deps()
  await notifyAddonCancellationCleared(db(null, "atolye@x.com"), { accountWorkshopId: "w1", row }, d.deps)
  expect(d.sent[0].to).toBe("atolye@x.com")
})

test("alıcı yoksa göndermez", async () => {
  const d = deps()
  const r = await notifyAddonCancellationCleared(db(null, null), { accountWorkshopId: "w1", row }, d.deps)
  expect(r).toEqual({ notified: false, reason: "no_recipient" })
  expect(d.sent).toHaveLength(0)
})

test("gönderim hatası fırlatmaz, sonuç olarak döner", async () => {
  const d = deps(false)
  const r = await notifyAddonCancellationCleared(db("sahip@x.com", null), { accountWorkshopId: "w1", row }, d.deps)
  expect(r).toEqual({ notified: false, reason: "send_failed", error: "smtp down" })
})

test("ilk sahip seçimi belirleyici sıralar: üyelik, kullanıcı kaydı, üyelik kimliği", async () => {
  let orderBy: unknown
  const spy: CancellationNoticeDb = {
    workshopMembership: {
      findMany: async (args) => {
        orderBy = args.orderBy
        return [{ user: { email: "sahip@x.com", firstName: null } }]
      },
    },
    user: { findFirst: async () => null },
    workshop: { findUnique: async () => ({ name: "Usta Oto", email: null }) },
  }
  await notifyAddonCancellationCleared(spy, { accountWorkshopId: "w1", row }, deps().deps)
  expect(orderBy).toEqual([{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }])
})

test("bildirilemeyen nedenler tekrarsız ve 'sahibe ayrıca haber verin' içerir", () => {
  expect(CANCELLATION_NOTICE_REASONS.no_recipient).toBe("İş yeri sahibinin kayıtlı e-posta adresi yok; sahibe ayrıca haber verin.")
  expect(CANCELLATION_NOTICE_REASONS.send_failed).toBe("Bilgilendirme e-postası gönderilemedi; sahibe ayrıca haber verin.")
})
