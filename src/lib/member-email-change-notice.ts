import { prisma } from "@/lib/db"
import { memberEmailChangedNoticeEmail } from "@/lib/emails/system-emails"
import { sendSystemEmail, type SystemEmailDeps } from "@/lib/emails/send-system-email"

/** Bildirimin denetim eylemi; etiketi `activity-labels.ts`'te. */
export const MEMBER_EMAIL_CHANGE_NOTICE_AUDIT_ACTION = "member_email_change_notice"

export type MemberEmailChangeNoticeKind = "changed" | "removed"

/** Bildirimin kullandığı en küçük Prisma yüzeyi (testte sahtelenir). */
export type MemberEmailChangeNoticeDb = {
  workshop: {
    findUnique(args: { where: { id: string }; select: { name: true } }): Promise<{ name: string } | null>
  }
  user: {
    findUnique(args: { where: { id: string }; select: { firstName: true } }): Promise<{ firstName: string | null } | null>
  }
  auditLog: {
    create(args: {
      data: {
        workshopId: string
        actorUserId: string
        entityType: string
        entityId: string
        action: string
        metadataJson: string
      }
    }): Promise<unknown>
  }
}

export type MemberEmailChangeNoticeDeps = {
  db?: MemberEmailChangeNoticeDb
  email?: SystemEmailDeps
}

export type MemberEmailChangeNoticeInput = {
  kind: MemberEmailChangeNoticeKind
  /** Hesaptan çıkan adres — bildirimin alıcısı. */
  to: string
  workshopId: string
  targetUserId: string
  actorUserId: string
  /** Değişikliği yapan taraf; konsol yolu `support` verir (#1459). Varsayılan `tenant`. */
  initiatedBy?: "tenant" | "support"
}

/**
 * Onaylanan doğrulamadan sonra bildirim gerekiyor mu? Yalnız DEĞİŞİKLİKTE
 * (eski adres vardı); ilk eklemede çıkan bir adres yoktur → `null`. Onayı üye
 * kendisi verir, denetimdeki aktör de odur.
 */
export function changeNoticeAfterVerified(verified: {
  userId: string
  workshopId: string
  previousEmail: string | null
}): MemberEmailChangeNoticeInput | null {
  if (!verified.previousEmail) return null
  return {
    kind: "changed",
    to: verified.previousEmail,
    workshopId: verified.workshopId,
    targetUserId: verified.userId,
    actorUserId: verified.userId,
  }
}

/**
 * Üyenin ESKİ adresine "adresiniz değiştirildi / kaldırıldı" bildirimi
 * (#1448, #1456). Ele geçirme yolunun tespit kontrolüdür: yetkili biri adresi
 * kendi adresiyle değiştirip "Şifremi unuttum" kullanırsa ya da adresi kaldırıp
 * panelden şifre sıfırlarsa üye habersiz kalmaz.
 *
 * En-iyi-çaba ve KAYITTAN SONRA: değişiklik zaten işlenmiştir, gönderim
 * hatası onu geri almaz. Bu fonksiyon FIRLATMAZ. Sonuç ayrı bir denetim
 * satırına (`member_email_change_notice`) düşer, başarısızlık ayrıca
 * `console.error` ile loglanır — tespit kontrolü sessizce başarısız olmasın
 * (#1450 `workshop_user_email_notice` ile aynı desen).
 *
 * Alıcı eski adrestir; kitle "workshop" (kayıt iş yerinin İletişim
 * Kayıtları'nda görünür, iç kayıt değildir). Yeni adres bildirime yazılmaz.
 */
export async function sendMemberEmailChangeNotice(
  i: MemberEmailChangeNoticeInput,
  deps: MemberEmailChangeNoticeDeps = {},
): Promise<{ sent: boolean }> {
  const db = deps.db ?? prisma
  let sent = false
  try {
    const [workshop, target] = await Promise.all([
      db.workshop.findUnique({ where: { id: i.workshopId }, select: { name: true } }),
      db.user.findUnique({ where: { id: i.targetUserId }, select: { firstName: true } }),
    ])
    const mail = memberEmailChangedNoticeEmail({
      kind: i.kind,
      workshopName: workshop?.name ?? "BakimX",
      firstName: target?.firstName ?? undefined,
      initiatedBy: i.initiatedBy,
    })
    // `sendSystemEmail` fırlatmaz ({ ok } döner).
    const result = await sendSystemEmail(
      {
        to: i.to,
        subject: mail.subject,
        html: mail.html,
        workshopId: i.workshopId,
        templateKey: "member_email_change_notice",
        audience: "workshop",
      },
      deps.email,
    )
    sent = result.ok
  } catch (e) {
    console.error("[member-email-change-notice] notice failed:", e instanceof Error ? e.message : e)
  }
  if (!sent) {
    console.error("[member-email-change-notice] notice not delivered", {
      workshopId: i.workshopId,
      targetUserId: i.targetUserId,
      kind: i.kind,
    })
  }
  try {
    await db.auditLog.create({
      data: {
        workshopId: i.workshopId,
        actorUserId: i.actorUserId,
        entityType: "User",
        entityId: i.targetUserId,
        action: MEMBER_EMAIL_CHANGE_NOTICE_AUDIT_ACTION,
        metadataJson: JSON.stringify({ targetUserId: i.targetUserId, kind: i.kind, sent }),
      },
    })
  } catch (e) {
    console.error("[member-email-change-notice] notice audit failed:", e instanceof Error ? e.message : e)
  }
  return { sent }
}
