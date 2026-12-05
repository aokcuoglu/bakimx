import { branchReopenedEmail } from "@/lib/emails/system-emails"
import { sendSystemEmail, type SystemEmailDeps } from "@/lib/emails/send-system-email"
import { resolveOwnerRecipient, type OwnerRecipientDb } from "@/lib/billing/owner-recipient"

/** Alıcıyı bulmak için gereken en küçük veritabanı yüzeyi (testte sahtelenir). */
export type BranchReopenNoticeDb = OwnerRecipientDb & {
  workshop: {
    findUnique(args: {
      where: { id: string }
      select: { name: true; email: true }
    }): Promise<{ name: string; email: string | null } | null>
  }
}

export type BranchReopenNoticeResult =
  | { notified: true }
  | { notified: false; reason: "no_recipient" | "send_failed"; error?: string }

export const BRANCH_REOPEN_NOTICE_REASONS: Record<"no_recipient" | "send_failed", string> = {
  no_recipient: "İş yeri sahibinin kayıtlı e-posta adresi yok; sahibe ayrıca haber verin.",
  send_failed: "Bilgilendirme e-postası gönderilemedi; sahibe ayrıca haber verin.",
}

/**
 * Kapalı şube yeniden açılınca hesap atölyesinin sahibine bilgi e-postası gider (#1216).
 * Alıcı kuralı `resolveOwnerRecipient`'ta; alıcı yoksa gönderilmez. En-iyi-çaba: hata
 * fırlatmaz, sonucu döner — yeniden açma işlemi zaten kaydedilmiştir.
 */
export async function notifyBranchReopened(
  db: BranchReopenNoticeDb,
  i: { accountWorkshopId: string; branchName: string },
  deps?: SystemEmailDeps,
): Promise<BranchReopenNoticeResult> {
  const workshop = await db.workshop.findUnique({ where: { id: i.accountWorkshopId }, select: { name: true, email: true } })
  const to = workshop ? (await resolveOwnerRecipient(db, i.accountWorkshopId, workshop.email)).email : null
  if (!workshop || !to) return { notified: false, reason: "no_recipient" }
  const built = branchReopenedEmail({ workshopName: workshop.name, branchName: i.branchName })
  const sent = await sendSystemEmail(
    {
      to,
      subject: built.subject,
      html: built.html,
      workshopId: i.accountWorkshopId,
      templateKey: "branch_reopened",
      audience: "workshop",
    },
    deps,
  )
  return sent.ok ? { notified: true } : { notified: false, reason: "send_failed", error: sent.error }
}
