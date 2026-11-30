import { addonCancellationClearedEmail } from "@/lib/emails/system-emails"
import { sendSystemEmail, type SystemEmailDeps } from "@/lib/emails/send-system-email"
import type { AdminAddonCancellationRow } from "@/lib/billing/admin-addon-cancellations"

/** Alıcıyı bulmak için gereken en küçük veritabanı yüzeyi (testte sahtelenir). */
export type CancellationNoticeDb = {
  workshopMembership: {
    findMany(args: {
      where: { workshopId: string; role: "owner"; isActive: true; user: { isActive: true; email: { not: null } } }
      select: { user: { select: { email: true } } }
      orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }]
      take: number
    }): Promise<{ user: { email: string | null } }[]>
  }
  workshop: {
    findUnique(args: {
      where: { id: string }
      select: { name: true; email: true }
    }): Promise<{ name: string; email: string | null } | null>
  }
}

export type CancellationNoticeResult =
  | { notified: true }
  | { notified: false; reason: "no_recipient" | "send_failed"; error?: string }

export const CANCELLATION_NOTICE_REASONS: Record<"no_recipient" | "send_failed", string> = {
  no_recipient: "İş yeri sahibinin kayıtlı e-posta adresi yok; sahibe ayrıca haber verin.",
  send_failed: "Bilgilendirme e-postası gönderilemedi; sahibe ayrıca haber verin.",
}

/**
 * Admin geçerli (planlı ya da vadesi geçmiş) bir dönem sonu iptalini kaldırınca
 * hesap atölyesinin sahibine bilgi e-postası gider (#1194). Alıcı: e-postası olan
 * ilk etkin sahip (en eski üyelik; eşitlikte kullanıcı kaydı, sonra üyelik kimliği); yoksa atölyenin kendi e-postası; ikisi de
 * yoksa gönderilmez. En-iyi-çaba: hata fırlatmaz, sonucu döner — işlem zaten
 * kaydedilmiştir.
 */
export async function notifyAddonCancellationCleared(
  db: CancellationNoticeDb,
  i: { accountWorkshopId: string; row: Pick<AdminAddonCancellationRow, "key" | "name" | "effectiveQuantity" | "effectiveAt"> },
  deps?: SystemEmailDeps,
): Promise<CancellationNoticeResult> {
  const [owners, workshop] = await Promise.all([
    db.workshopMembership.findMany({
      where: { workshopId: i.accountWorkshopId, role: "owner", isActive: true, user: { isActive: true, email: { not: null } } },
      select: { user: { select: { email: true } } },
      orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }],
      take: 1,
    }),
    db.workshop.findUnique({ where: { id: i.accountWorkshopId }, select: { name: true, email: true } }),
  ])
  const to = owners[0]?.user.email || workshop?.email || null
  if (!workshop || !to) return { notified: false, reason: "no_recipient" }
  const built = addonCancellationClearedEmail({
    workshopName: workshop.name,
    addonName: i.row.name,
    quantity: i.row.key === "multiBranch" ? i.row.effectiveQuantity : undefined,
    effectiveAt: i.row.effectiveAt,
  })
  const sent = await sendSystemEmail(
    {
      to,
      subject: built.subject,
      html: built.html,
      workshopId: i.accountWorkshopId,
      templateKey: "addon_cancellation_cleared",
      audience: "workshop",
    },
    deps,
  )
  return sent.ok ? { notified: true } : { notified: false, reason: "send_failed", error: sent.error }
}
