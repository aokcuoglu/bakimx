import { branchReopenedEmail } from "@/lib/emails/system-emails"
import { sendSystemEmail, type SystemEmailDeps } from "@/lib/emails/send-system-email"
import { resolveBranchReopenRecipient, type BranchReopenRecipientDb } from "@/lib/branches/reopen-branch-recipient"

/** Alıcıyı bulmak için gereken en küçük veritabanı yüzeyi (testte sahtelenir). */
export type BranchReopenNoticeDb = BranchReopenRecipientDb & {
  workshop: {
    findUnique(args: {
      where: { id: string }
      select: { name: true; email: true }
    }): Promise<{ name: string; email: string | null } | null>
  }
}

export type BranchReopenNoticeResult =
  | { notified: true; to: string; recipientKind: "owner" | "workshop" }
  | { notified: false; reason: "no_recipient" | "send_failed"; error?: string }

export const BRANCH_REOPEN_NOTICE_REASONS: Record<"no_recipient" | "send_failed", string> = {
  no_recipient: "Aktif iş yeri sahibinin ve iş yerinin kayıtlı e-posta adresi yok; sahibe ayrıca haber verin.",
  send_failed: "Bilgilendirme e-postası gönderilemedi; sahibe ayrıca haber verin.",
}

export const BRANCH_REOPEN_NOTICE_SENT: Record<"owner" | "workshop", string> = {
  owner: "Şube yeniden açıldı, iş yeri sahibine e-posta gönderildi",
  workshop: "Bilgilendirme iş yerinin kayıtlı e-posta adresine gönderildi; e-postası olan aktif iş yeri sahibi bulunamadı.",
}

/**
 * Kapalı şube yeniden açılınca hesap atölyesinin sahibine bilgi e-postası gider (#1216).
 * Alıcı kuralı `resolveBranchReopenRecipient`'ta (#1466); alıcı yoksa gönderilmez. En-iyi-çaba: hata
 * fırlatmaz, sonucu döner — yeniden açma işlemi zaten kaydedilmiştir.
 */
export async function notifyBranchReopened(
  db: BranchReopenNoticeDb,
  i: { accountWorkshopId: string; branchName: string },
  deps?: SystemEmailDeps,
): Promise<BranchReopenNoticeResult> {
  const workshop = await db.workshop.findUnique({ where: { id: i.accountWorkshopId }, select: { name: true, email: true } })
  const recipient = workshop ? await resolveBranchReopenRecipient(db, i.accountWorkshopId, workshop.email) : null
  if (!workshop || !recipient?.email) return { notified: false, reason: "no_recipient" }
  const to = recipient.email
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
  return sent.ok ? { notified: true, to, recipientKind: recipient.kind } : { notified: false, reason: "send_failed", error: sent.error }
}
