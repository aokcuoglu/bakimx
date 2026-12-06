import type { UserRole } from "@prisma/client"
import { MEMBER_DETAILS_CHANGED_MEANWHILE } from "@/lib/member-email-rules"
import { ROLES_REQUIRING_EMAIL } from "@/lib/roles"

/** İşlem içindeki en küçük yazım yüzeyi (testte sahtelenir). */
export type MemberEmailRemovalTx = {
  user: {
    updateMany(args: {
      where: {
        id: string
        workshopId: string
        email: string
        username: { not: null }
        role: { notIn: UserRole[] }
      }
      data: { email: null }
    }): Promise<{ count: number }>
  }
  memberEmailVerification: {
    deleteMany(args: { where: { userId: string } }): Promise<{ count: number }>
  }
  passwordResetToken: {
    updateMany(args: {
      where: { userId: string; usedAt: null }
      data: { usedAt: Date }
    }): Promise<{ count: number }>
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

export type MemberEmailRemovalDb = {
  $transaction<T>(fn: (tx: MemberEmailRemovalTx) => Promise<T>): Promise<T>
}

export type MemberEmailRemovalResult = { ok: true } | { ok: false; error: string }

/** Kaldırmanın denetim eylemi; etiketi `activity-labels.ts`'te. */
export const MEMBER_EMAIL_REMOVED_AUDIT_ACTION = "member_email_removed"

export type RemoveMemberEmailInput = {
  workshopId: string
  userId: string
  actorUserId: string
  email: string
  username: string | null
  now: Date
  /** Denetim eylemi (varsayılan: kiracı akışı); konsol kendi eylemini verir. */
  auditAction?: string
}

/**
 * Üyenin e-postasını kaldırır (#1448) — yazım, temizlik ve denetim TEK işlemde.
 *
 * `where` koşulları iki DB CHECK'ini aynalar: kullanıcı adı yoksa
 * (`User_identity_present`) ya da rol e-posta zorunluysa
 * (`User_privileged_role_requires_email`, BAK-40) yazım hiç olmaz; `email`
 * koşulu da okuma ile yazma arasında adres değiştiyse yanlış adresi silmez.
 * `count === 0` → ham kısıt hatası değil anlamlı mesaj.
 *
 * Aynı işlemde: bekleyen doğrulama silinir (eski adresin üzerine yazmasın) ve
 * kullanılmamış şifre sıfırlama bağlantıları `usedAt` ile öldürülür — eski
 * adrese gitmiş bir bağlantı kaldırmadan sonra hesabı açamamalı. Açık
 * oturumlar sürer (karar, #1448).
 *
 * İşlem İÇİ gövde (#1507): kendi işlemini açmaz. Atölye tarafı bunu, aktör ve
 * hedef rütbesini Workshop kilidi altında yeniden sınadığı aynı `$transaction`
 * içinde çağırır; konsol `removeMemberEmail` sarmalayıcısını kullanır.
 */
export async function removeMemberEmailTx(
  tx: MemberEmailRemovalTx,
  i: RemoveMemberEmailInput,
): Promise<MemberEmailRemovalResult> {
  const { count } = await tx.user.updateMany({
    where: {
      id: i.userId,
      workshopId: i.workshopId,
      email: i.email,
      username: { not: null },
      role: { notIn: [...ROLES_REQUIRING_EMAIL] },
    },
    data: { email: null },
  })
  if (count === 0) return { ok: false, error: MEMBER_DETAILS_CHANGED_MEANWHILE }
  await tx.memberEmailVerification.deleteMany({ where: { userId: i.userId } })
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
      action: i.auditAction ?? MEMBER_EMAIL_REMOVED_AUDIT_ACTION,
      metadataJson: JSON.stringify({ previousEmail: i.email, username: i.username }),
    },
  })
  return { ok: true }
}

/** Kaldırmayı kendi işleminde yapar (yönetim konsolu). Gövde: `removeMemberEmailTx`. */
export async function removeMemberEmail(
  db: MemberEmailRemovalDb,
  i: RemoveMemberEmailInput,
): Promise<MemberEmailRemovalResult> {
  return db.$transaction((tx) => removeMemberEmailTx(tx, i))
}
