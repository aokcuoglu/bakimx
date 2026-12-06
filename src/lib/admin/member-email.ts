import type { UserRole } from "@prisma/client"
import {
  MEMBER_EMAIL_ALREADY_SET,
  MEMBER_EMAIL_NOT_SET,
  MEMBER_EMAIL_REMOVE_NEEDS_USERNAME,
  MEMBER_EMAIL_UNCHANGED,
  memberEmailRemoveRoleMessage,
} from "@/lib/member-email-rules"
import { roleRequiresEmail } from "@/lib/roles"

/**
 * Yönetim konsolundan (founder, `manageWorkshops`) e-postasız üyeye e-posta
 * ekleme kuralları (#1450).
 *
 * Saf modül (Prisma yok): action veriyi okur, kararı burası verir. Kiracı
 * tarafındaki kural (`@/lib/member-email-rules`, #1442) yetki/rütbe kontrolü
 * içerir; konsolda aktör kiracı üyesi olmadığı için o iki kural burada yoktur.
 * Mesajlar da aktörün bakış açısıyla yazılır ("ekibinizde" değil, "bu iş
 * yerinde"). Başka atölyenin adı ya da kimliği mesaja girmez.
 */

export const ADMIN_MEMBER_EMAIL_SAME_WORKSHOP = "Bu e-posta bu iş yerinde başka bir kullanıcıya kayıtlı."
export const ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT = "Bu e-posta başka bir iş yerindeki hesaba bağlı."
export const ADMIN_MEMBER_EMAIL_PENDING_INVITE =
  "Bu e-posta için bu iş yerinde bekleyen bir davet var. Önce iş yeri sahibi daveti iptal etmeli."

export const ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION =
  "Bu e-posta başka bir kullanıcı için doğrulama bekliyor. Önce o doğrulama iptal edilmeli ya da süresi dolmalı."

/** `User.email` global tekildir: çakışan adres bu iş yerinde mi, başka bir hesapta mı? */
export function adminMemberEmailConflictMessage(ownerWorkshopId: string, workshopId: string): string {
  return ownerWorkshopId === workshopId ? ADMIN_MEMBER_EMAIL_SAME_WORKSHOP : ADMIN_MEMBER_EMAIL_OTHER_ACCOUNT
}

export const ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN_ADDRESS =
  "Bu adres bir platform yöneticisine ait; iş yeri üyesine atanamaz."

export type AdminAddMemberEmailInput = {
  /** Hedef kullanıcının iş yeri (sunucuda `findFirst({ id, workshopId })` ile eşlenmiş). */
  workshopId: string
  target: { email: string | null }
  /** Bu adresi zaten taşıyan kullanıcı (varsa). */
  emailOwner: { workshopId: string } | null
  /** Bu iş yerinde aynı adrese açılmış, süresi dolmamış bekleyen davet var mı? */
  hasLiveInvite: boolean
  /**
   * Bu adres BAŞKA bir kullanıcı için süresi dolmamış e-posta doğrulaması
   * (#1447) bekliyor mu? Doğrudan yazım o doğrulamayı sessizce öldürürdü.
   */
  hasPendingVerificationForOther?: boolean
  /** Adres `ADMIN_EMAILS`te ya da bir platform yöneticisinin e-postası mı? (#1474) */
  newEmailIsPlatformAdmin?: boolean
}

/** Engel varsa yöneticiye gösterilecek Türkçe mesaj, yoksa `null`. */
export function evaluateAdminAddMemberEmail({
  workshopId,
  target,
  emailOwner,
  hasLiveInvite,
  hasPendingVerificationForOther = false,
  newEmailIsPlatformAdmin = false,
}: AdminAddMemberEmailInput): string | null {
  // Kapsam yalnız EKLEME: mevcut e-postayı değiştirmek ayrı bir akış.
  if (target.email) return MEMBER_EMAIL_ALREADY_SET
  if (newEmailIsPlatformAdmin) return ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN_ADDRESS
  if (emailOwner) return adminMemberEmailConflictMessage(emailOwner.workshopId, workshopId)
  // Davet kabul edilince aynı adresle ikinci bir hesap açılmaya çalışılırdı.
  if (hasLiveInvite) return ADMIN_MEMBER_EMAIL_PENDING_INVITE
  if (hasPendingVerificationForOther) return ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION
  return null
}

// ── E-posta değiştirme ve kaldırma (#1459) ────────────────────────────────

export const ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN = "Platform yöneticisi hesabının e-postası buradan değiştirilemez."

export type AdminChangeMemberEmailInput = {
  workshopId: string
  actorUserId: string
  target: { id: string; email: string | null; isPlatformAdmin: boolean }
  /** Normalize edilmiş yeni adres. */
  newEmail: string
  /** Yeni adresi zaten taşıyan kullanıcı (varsa). */
  emailOwner: { id: string; workshopId: string } | null
  hasLiveInvite: boolean
  hasPendingVerificationForOther?: boolean
  newEmailIsPlatformAdmin?: boolean
}

/**
 * E-postası OLAN üyenin adresini konsoldan değiştirme kuralları. Konsolda
 * rütbe kuralı yoktur; platform yöneticisi hesabı ve aktörün kendisi reddedilir.
 */
export function evaluateAdminChangeMemberEmail({
  workshopId,
  actorUserId,
  target,
  newEmail,
  emailOwner,
  hasLiveInvite,
  hasPendingVerificationForOther = false,
  newEmailIsPlatformAdmin = false,
}: AdminChangeMemberEmailInput): string | null {
  if (target.id === actorUserId || target.isPlatformAdmin) return ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN
  if (!target.email) return MEMBER_EMAIL_NOT_SET
  if (newEmail === target.email) return MEMBER_EMAIL_UNCHANGED
  if (newEmailIsPlatformAdmin) return ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN_ADDRESS
  if (emailOwner && emailOwner.id !== target.id) {
    return adminMemberEmailConflictMessage(emailOwner.workshopId, workshopId)
  }
  if (hasLiveInvite) return ADMIN_MEMBER_EMAIL_PENDING_INVITE
  if (hasPendingVerificationForOther) return ADMIN_MEMBER_EMAIL_PENDING_VERIFICATION
  return null
}

export type AdminRemoveMemberEmailInput = {
  actorUserId: string
  target: { id: string; email: string | null; username: string | null; role: UserRole; isPlatformAdmin: boolean }
}

/** İki DB CHECK'inin (`User_identity_present`, BAK-40) uygulama tarafı ikizi. */
export function evaluateAdminRemoveMemberEmail({ actorUserId, target }: AdminRemoveMemberEmailInput): string | null {
  if (target.id === actorUserId || target.isPlatformAdmin) return ADMIN_MEMBER_EMAIL_PLATFORM_ADMIN
  if (!target.email) return MEMBER_EMAIL_NOT_SET
  if (!target.username) return MEMBER_EMAIL_REMOVE_NEEDS_USERNAME
  if (roleRequiresEmail(target.role)) return memberEmailRemoveRoleMessage(target.role)
  return null
}
