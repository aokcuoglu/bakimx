import { prisma } from "@/lib/db"
import { memberEmailSelfAddedOwnerNoticeEmail } from "@/lib/emails/system-emails"
import type { SystemEmailDeps } from "@/lib/emails/send-system-email"
import {
  sendOwnerMemberEmailNotice,
  type MemberEmailNoticeDb,
  type MemberEmailNoticeResult,
} from "@/lib/admin/member-email-notice"

/** Bildirimin denetim eylemi; etiketi `activity-labels.ts`'te. */
export const MEMBER_EMAIL_SELF_ADDED_NOTICE_AUDIT_ACTION = "member_email_self_added_notice"

/** Bildirimin kullandığı en küçük Prisma yüzeyi (testte sahtelenir). */
export type MemberEmailSelfAddedNoticeDb = MemberEmailNoticeDb & {
  user: MemberEmailNoticeDb["user"] & {
    findUnique(args: {
      where: { id: string }
      select: { firstName: true; lastName: true; username: true }
    }): Promise<{ firstName: string | null; lastName: string | null; username: string | null } | null>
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

export type MemberEmailSelfAddedNoticeDeps = {
  db?: MemberEmailSelfAddedNoticeDb
  email?: SystemEmailDeps
}

export type MemberEmailSelfAddedNoticeInput = {
  workshopId: string
  userId: string
  email: string
}

/**
 * Onaylanan doğrulamadan sonra sahip bildirimi gerekiyor mu? Yalnız üyenin
 * kendi profilinden başlattığı istekte (#1449); ekip panelinden başlatılanı
 * sahip zaten kendisi yapmıştır → `null`.
 */
export function ownerNoticeAfterVerified(verified: {
  userId: string
  workshopId: string
  email: string
  selfInitiated: boolean
}): MemberEmailSelfAddedNoticeInput | null {
  if (!verified.selfInitiated) return null
  return { workshopId: verified.workshopId, userId: verified.userId, email: verified.email }
}

/**
 * Üye kendi e-postasını ekleyip doğruladığında iş yerinin TÜM etkin sahiplerine
 * bilgi e-postası (#1458). Adres artık şifre sıfırlamaya ve e-posta gerektiren
 * rollere açıktır; sahip habersiz kalmamalı.
 *
 * En-iyi-çaba ve KAYITTAN SONRA: bağlama zaten işlenmiştir. Bu fonksiyon
 * FIRLATMAZ; sonuç ayrı bir denetim satırına (`member_email_self_added_notice`)
 * düşer, eksik teslimat `console.error` ile loglanır.
 */
export async function sendMemberEmailSelfAddedNotice(
  i: MemberEmailSelfAddedNoticeInput,
  deps: MemberEmailSelfAddedNoticeDeps = {},
): Promise<MemberEmailNoticeResult> {
  const db = deps.db ?? prisma
  let notice: MemberEmailNoticeResult = { recipients: 0, sent: 0 }
  try {
    const member = await db.user.findUnique({
      where: { id: i.userId },
      select: { firstName: true, lastName: true, username: true },
    })
    const memberLabel =
      [member?.firstName, member?.lastName].filter(Boolean).join(" ") || member?.username || "Kullanıcı"
    notice = await sendOwnerMemberEmailNotice(
      db,
      {
        workshopId: i.workshopId,
        excludeUserId: i.userId,
        excludeEmails: [i.email],
        templateKey: "member_email_self_added",
        build: ({ workshopName }) =>
          memberEmailSelfAddedOwnerNoticeEmail({ workshopName, memberLabel, email: i.email }),
      },
      deps.email,
    )
  } catch (e) {
    console.error("[member-email-self-added-notice] notice failed:", e instanceof Error ? e.message : e)
  }
  if (notice.recipients === 0 || notice.sent < notice.recipients) {
    console.error("[member-email-self-added-notice] notice not fully delivered", {
      workshopId: i.workshopId,
      targetUserId: i.userId,
      ...notice,
    })
  }
  try {
    await db.auditLog.create({
      data: {
        workshopId: i.workshopId,
        actorUserId: i.userId,
        entityType: "User",
        entityId: i.userId,
        action: MEMBER_EMAIL_SELF_ADDED_NOTICE_AUDIT_ACTION,
        metadataJson: JSON.stringify({
          targetUserId: i.userId,
          recipients: notice.recipients,
          sent: notice.sent,
        }),
      },
    })
  } catch (e) {
    console.error("[member-email-self-added-notice] notice audit failed:", e instanceof Error ? e.message : e)
  }
  return notice
}
