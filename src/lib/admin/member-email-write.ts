import { MEMBER_EMAIL_ALREADY_SET, MEMBER_EMAIL_CHANGED_MEANWHILE } from "@/lib/member-email-rules"
import { isUniqueConstraintError } from "@/lib/prisma-errors"
import { ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT, adminMemberEmailConflictMessage } from "./member-email"

/** İşlem içindeki en küçük yazım yüzeyi (testte sahtelenir). */
export type AdminMemberEmailWriteTx = {
  user: {
    updateMany(args: {
      where: { id: string; workshopId: string; email: null }
      data: { email: string }
    }): Promise<{ count: number }>
  }
  memberEmailVerification: {
    deleteMany(args: { where: { userId: string } }): Promise<{ count: number }>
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

export type AdminMemberEmailWriteDb = {
  $transaction<T>(fn: (tx: AdminMemberEmailWriteTx) => Promise<T>): Promise<T>
  user: {
    findUnique(args: {
      where: { email: string }
      select: { workshopId: true }
    }): Promise<{ workshopId: string } | null>
  }
}

export type AdminMemberEmailWriteResult = { ok: true } | { ok: false; error: string }

/** Yazımın denetim eylemi; etiketi `activity-labels.ts`'te. */
export const ADMIN_MEMBER_EMAIL_AUDIT_ACTION = "workshop_user_email_added"

/**
 * Yönetim konsolundan e-posta yazımı ve denetim kaydı TEK işlemde (#1450):
 * denetim kaydı olmadan yazılmış bir adres mümkün değildir — bu yazım hesabı
 * şifre sıfırlamaya açar, izsiz kalmamalı.
 *
 * `email: null` koşulu yarışı kapatır: iş yeri sahibi aynı anda eklerse ikinci
 * yazım mevcut adresin üzerine yazmaz (`count === 0`). Okuma ile yazma arasında
 * adres başka bir hesaba bağlandıysa (P2002) ham kısıt metni değil anlamlı
 * mesaj döner. Diğer hatalar fırlar. Hedefin bekleyen e-posta doğrulaması
 * (#1447) aynı işlemde silinir.
 */
export async function writeAdminMemberEmail(
  db: AdminMemberEmailWriteDb,
  i: { workshopId: string; userId: string; actorUserId: string; email: string; username: string | null },
): Promise<AdminMemberEmailWriteResult> {
  try {
    return await db.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: i.userId, workshopId: i.workshopId, email: null },
        data: { email: i.email },
      })
      if (count === 0) return { ok: false, error: MEMBER_EMAIL_ALREADY_SET }
      // #1447: kullanıcının bekleyen doğrulaması artık anlamsız — bağlantısı
      // doğrulanmış adresin üzerine yazmamalı, listede "bekliyor" kalmamalı.
      await tx.memberEmailVerification.deleteMany({ where: { userId: i.userId } })
      await tx.auditLog.create({
        data: {
          workshopId: i.workshopId,
          actorUserId: i.actorUserId,
          entityType: "User",
          entityId: i.userId,
          action: ADMIN_MEMBER_EMAIL_AUDIT_ACTION,
          metadataJson: JSON.stringify({ targetUserId: i.userId, email: i.email, username: i.username }),
        },
      })
      return { ok: true }
    })
  } catch (e) {
    if (!isUniqueConstraintError(e, "email")) throw e
    return conflictResult(db, i.email, i.workshopId)
  }
}

/** P2002: adres okuma ile yazma arasında başka bir hesaba bağlandı → anlamlı mesaj. */
async function conflictResult(
  db: { user: AdminMemberEmailWriteDb["user"] },
  email: string,
  workshopId: string,
): Promise<AdminMemberEmailWriteResult> {
  const owner = await db.user.findUnique({ where: { email }, select: { workshopId: true } }).catch(() => null)
  return {
    ok: false,
    error: owner ? adminMemberEmailConflictMessage(owner.workshopId, workshopId) : ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT,
  }
}

/** Değiştirmenin denetim eylemi; etiketi `activity-labels.ts`'te. */
export const ADMIN_MEMBER_EMAIL_CHANGED_AUDIT_ACTION = "workshop_user_email_changed"

/** Değiştirme işlemindeki en küçük yazım yüzeyi (testte sahtelenir). */
export type AdminMemberEmailChangeTx = {
  user: {
    updateMany(args: {
      where: { id: string; workshopId: string; email: string }
      data: { email: string }
    }): Promise<{ count: number }>
  }
  memberEmailVerification: AdminMemberEmailWriteTx["memberEmailVerification"]
  passwordResetToken: {
    updateMany(args: {
      where: { userId: string; usedAt: null }
      data: { usedAt: Date }
    }): Promise<{ count: number }>
  }
  auditLog: AdminMemberEmailWriteTx["auditLog"]
}

export type AdminMemberEmailChangeDb = {
  $transaction<T>(fn: (tx: AdminMemberEmailChangeTx) => Promise<T>): Promise<T>
  user: AdminMemberEmailWriteDb["user"]
}

/**
 * Yönetim konsolundan e-postası OLAN üyenin adresini değiştirir (#1459) —
 * yazım, bekleyen doğrulamanın silinmesi, kullanılmamış şifre sıfırlama
 * bağlantılarının öldürülmesi ve denetim kaydı TEK işlemde. Yeni adres
 * doğrulanmadan yazılır (alpkaan kararı); açık oturumlar sürer.
 *
 * `email: previousEmail` koşulu yarışı kapatır: okuma ile yazma arasında adres
 * değiştiyse `count === 0` → yazım ve denetim yok. P2002 → anlamlı mesaj.
 */
export async function changeAdminMemberEmail(
  db: AdminMemberEmailChangeDb,
  i: {
    workshopId: string
    userId: string
    actorUserId: string
    previousEmail: string
    email: string
    username: string | null
    now: Date
  },
): Promise<AdminMemberEmailWriteResult> {
  try {
    return await db.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: i.userId, workshopId: i.workshopId, email: i.previousEmail },
        data: { email: i.email },
      })
      if (count === 0) return { ok: false, error: MEMBER_EMAIL_CHANGED_MEANWHILE }
      await tx.memberEmailVerification.deleteMany({ where: { userId: i.userId } })
      // Eski adrese gitmiş bir bağlantı değişiklikten sonra hesabı açmamalı.
      await tx.passwordResetToken.updateMany({
        where: { userId: i.userId, usedAt: null },
        data: { usedAt: i.now },
      })
      await tx.auditLog.create({
        data: {
          workshopId: i.workshopId,
          actorUserId: i.actorUserId,
          entityType: "User",
          entityId: i.userId,
          action: ADMIN_MEMBER_EMAIL_CHANGED_AUDIT_ACTION,
          metadataJson: JSON.stringify({
            targetUserId: i.userId,
            previousEmail: i.previousEmail,
            email: i.email,
            username: i.username,
          }),
        },
      })
      return { ok: true }
    })
  } catch (e) {
    if (!isUniqueConstraintError(e, "email")) throw e
    return conflictResult(db, i.email, i.workshopId)
  }
}
