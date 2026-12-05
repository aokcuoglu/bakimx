import type { UserRole } from "@prisma/client"
import { ROLE_LABELS, ROLE_RANK, roleRequiresEmail } from "@/lib/roles"

/**
 * Kullanıcı adıyla açılmış üyeye e-posta ekleme kuralları (#1442).
 *
 * Saf modül (Prisma yok): action veriyi okur, kararı burası verir. Böylece karar
 * mantığı `@/lib/db` sahtelenmeden test edilir (repo-guardrails §7).
 */

export const MEMBER_EMAIL_SAME_WORKSHOP = "Bu e-posta zaten ekibinizde kayıtlı."
export const MEMBER_EMAIL_OTHER_ACCOUNT = "Bu e-posta başka bir hesaba bağlı. Farklı bir e-posta deneyin."
export const MEMBER_EMAIL_ALREADY_SET = "Bu kullanıcının zaten bir e-posta adresi var."
export const MEMBER_EMAIL_PENDING_INVITE =
  "Bu e-posta için bekleyen bir davet var. Önce daveti iptal edin."
export const MEMBER_EMAIL_SELF = "Kendi e-postanızı buradan ekleyemezsiniz."
export const MEMBER_EDIT_FORBIDDEN = "Bu kullanıcıyı düzenleme yetkiniz yok."

/**
 * `User.email` global tekildir: aynı adres bu atölyede mi, başka bir hesapta mı
 * kayıtlı? Başka atölyenin adı ya da kimliği sızdırılmaz.
 */
export function memberEmailConflictMessage(ownerWorkshopId: string, actorWorkshopId: string): string {
  return ownerWorkshopId === actorWorkshopId ? MEMBER_EMAIL_SAME_WORKSHOP : MEMBER_EMAIL_OTHER_ACCOUNT
}

export type AddMemberEmailInput = {
  actor: { id: string; role: UserRole; workshopId: string }
  target: { id: string; role: UserRole; email: string | null }
  /** Bu adresi zaten taşıyan kullanıcı (varsa). */
  emailOwner: { workshopId: string } | null
  /** Bu atölyede aynı adrese açılmış, süresi dolmamış bekleyen davet var mı? */
  hasLiveInvite: boolean
}

/** Engel varsa kullanıcıya gösterilecek Türkçe mesaj, yoksa `null`. */
export function evaluateAddMemberEmail({
  actor,
  target,
  emailOwner,
  hasLiveInvite,
}: AddMemberEmailInput): string | null {
  if (target.id === actor.id) return MEMBER_EMAIL_SELF
  // Kendinden üst rütbeli üye düzenlenemez (ör. müdür → yönetici).
  if (ROLE_RANK[target.role] > ROLE_RANK[actor.role]) return MEMBER_EDIT_FORBIDDEN
  // Kapsam yalnız EKLEME: mevcut e-postayı değiştirmek ayrı bir akış.
  if (target.email) return MEMBER_EMAIL_ALREADY_SET
  if (emailOwner) return memberEmailConflictMessage(emailOwner.workshopId, actor.workshopId)
  // Davet kabul edilince aynı adresle ikinci bir hesap açılmaya çalışılırdı.
  if (hasLiveInvite) return MEMBER_EMAIL_PENDING_INVITE
  return null
}

// ── E-posta değiştirme ve kaldırma (#1448) ────────────────────────────────

export const MEMBER_EMAIL_NOT_SET =
  "Bu kullanıcının e-posta adresi yok. Önce “E-posta ekle” ile ekleyin."
export const MEMBER_EMAIL_UNCHANGED = "Yeni adres mevcut adresle aynı."
export const MEMBER_EMAIL_CHANGED_MEANWHILE =
  "Üyenin e-posta adresi bu arada değişti. Sayfayı yenileyip tekrar deneyin."
export const MEMBER_DETAILS_CHANGED_MEANWHILE =
  "Üye bilgileri bu arada değişti. Sayfayı yenileyip tekrar deneyin."
export const MEMBER_EMAIL_SELF_EDIT = "Kendi e-postanızı buradan değiştiremezsiniz."
export const MEMBER_EMAIL_REMOVE_NEEDS_USERNAME =
  "Bu üyenin kullanıcı adı yok; e-posta kaldırılırsa giriş yapamaz. E-postayı kaldırmak yerine değiştirin."

/**
 * E-posta değiştirme/kaldırma için rütbe kapısı: hedef aktörden KESİNLİKLE
 * düşük rütbede olmalı; yalnız iş yeri yöneticisi (owner) eşit rütbede de
 * işlem yapar. Müdür başka bir müdürün adresini kendi adresiyle değiştirip
 * "Şifremi unuttum" ile hesabı ele geçiremesin (#1448).
 */
export function canEditMemberEmail(actorRole: UserRole, targetRole: UserRole): boolean {
  return actorRole === "owner" || ROLE_RANK[targetRole] < ROLE_RANK[actorRole]
}

/** E-posta zorunlu rolde (BAK-40) kaldırma reddi. */
export function memberEmailRemoveRoleMessage(role: UserRole): string {
  return `${ROLE_LABELS[role]} rolü için e-posta zorunludur. Önce rolü Usta ya da Çırak yapın.`
}

export type ChangeMemberEmailInput = {
  actor: { id: string; role: UserRole; workshopId: string }
  target: { id: string; role: UserRole; email: string | null }
  /** Normalize edilmiş yeni adres. */
  newEmail: string
  /** Yeni adresi zaten taşıyan kullanıcı (varsa). */
  emailOwner: { id: string; workshopId: string } | null
  /** Bu atölyede yeni adrese açılmış, süresi dolmamış bekleyen davet var mı? */
  hasLiveInvite: boolean
}

/**
 * E-postası OLAN üyenin adresini değiştirme kuralları. Yeni adres doğrudan
 * yazılmaz; #1447 doğrulama akışından geçer, üye onaylayana kadar eski adres
 * geçerli kalır. Engel varsa Türkçe mesaj, yoksa `null`.
 */
export function evaluateChangeMemberEmail({
  actor,
  target,
  newEmail,
  emailOwner,
  hasLiveInvite,
}: ChangeMemberEmailInput): string | null {
  if (target.id === actor.id) return MEMBER_EMAIL_SELF_EDIT
  if (!canEditMemberEmail(actor.role, target.role)) return MEMBER_EDIT_FORBIDDEN
  // E-postasız üyeye adres "E-posta ekle" ile verilir (#1442).
  if (!target.email) return MEMBER_EMAIL_NOT_SET
  if (newEmail === target.email) return MEMBER_EMAIL_UNCHANGED
  if (emailOwner && emailOwner.id !== target.id) {
    return memberEmailConflictMessage(emailOwner.workshopId, actor.workshopId)
  }
  if (hasLiveInvite) return MEMBER_EMAIL_PENDING_INVITE
  return null
}

export type RemoveMemberEmailInput = {
  actor: { id: string; role: UserRole; workshopId: string }
  target: { id: string; role: UserRole; email: string | null; username: string | null }
}

/**
 * E-posta kaldırma kuralları. İki DB CHECK'inin uygulama tarafı ikizi:
 * `User_identity_present` (e-posta YA DA kullanıcı adı) ve
 * `User_privileged_role_requires_email` (BAK-40). Davetle gelen (kullanıcı adı
 * olmayan) üyede kaldırma yok — giriş yolu kalmazdı.
 */
export function evaluateRemoveMemberEmail({ actor, target }: RemoveMemberEmailInput): string | null {
  if (target.id === actor.id) return MEMBER_EMAIL_SELF_EDIT
  if (!canEditMemberEmail(actor.role, target.role)) return MEMBER_EDIT_FORBIDDEN
  if (!target.email) return MEMBER_EMAIL_NOT_SET
  if (!target.username) return MEMBER_EMAIL_REMOVE_NEEDS_USERNAME
  if (roleRequiresEmail(target.role)) return memberEmailRemoveRoleMessage(target.role)
  return null
}

/** Kullanıcının kendi e-postasını profilden eklemesi (#1449). */
export const MEMBER_EMAIL_OWN_ALREADY_SET = "Hesabınızda zaten bir e-posta adresi var."
export const MEMBER_EMAIL_OWN_PENDING_INVITE =
  "Bu e-posta için iş yerinizde bekleyen bir davet var. Yöneticinize başvurun."

export type AddOwnEmailInput = {
  user: { email: string | null; workshopId: string }
  /** Bu adresi zaten taşıyan kullanıcı (varsa). */
  emailOwner: { workshopId: string } | null
  /** Kullanıcının iş yerinde aynı adrese açılmış, süresi dolmamış bekleyen davet var mı? */
  hasLiveInvite: boolean
}

/** Engel varsa kullanıcıya gösterilecek Türkçe mesaj, yoksa `null`. */
export function evaluateAddOwnEmail({ user, emailOwner, hasLiveInvite }: AddOwnEmailInput): string | null {
  // Kapsam yalnız EKLEME: mevcut e-postayı değiştirmek ayrı bir akış.
  if (user.email) return MEMBER_EMAIL_OWN_ALREADY_SET
  if (emailOwner) return memberEmailConflictMessage(emailOwner.workshopId, user.workshopId)
  // Davet kabul edilince aynı adresle ikinci bir hesap açılmaya çalışılırdı.
  if (hasLiveInvite) return MEMBER_EMAIL_OWN_PENDING_INVITE
  return null
}

export const MEMBER_EMAIL_SELF_SERVICE_IMPERSONATION = "Destek oturumunda e-posta işlemi yapılamaz."
export const MEMBER_EMAIL_SELF_SERVICE_PASSWORD_CHANGE = "Önce şifrenizi değiştirin."

export type OwnEmailSelfServiceSession = {
  /** Destek (impersonation) oturumunda gerçek yöneticinin kimliği. */
  impersonatorAdminId?: string | null
  mustChangePassword: boolean
  /** Oturum kullanıcısının ŞU ANKİ `User.email`'i. */
  email: string | null
}

/**
 * Profildeki e-posta işlemleri (ekle / yeniden gönder / iptal) bu oturumda
 * yapılabilir mi? (#1449) Engel varsa Türkçe mesaj, yoksa `null`.
 *
 * - Destek oturumu: adres kullanıcının kimliğidir; destek personeli onun yerine
 *   hesaba adres bağlayamaz.
 * - Geçici şifreli hesap: `requireIdentity()` `mustChangePassword`'u denetlemez,
 *   layout yalnız şifre formunu gösterse de action doğrudan çağrılabilir.
 * - E-postası olan hesap: profil akışı yalnız EKLEMEdir. Sahibin başlattığı
 *   adres değişikliği (#1448) bekliyorsa onu kullanıcı buradan yeniden
 *   gönderemez ya da iptal edemez.
 */
export function evaluateOwnEmailSelfServiceBlock(session: OwnEmailSelfServiceSession): string | null {
  if (session.impersonatorAdminId) return MEMBER_EMAIL_SELF_SERVICE_IMPERSONATION
  if (session.mustChangePassword) return MEMBER_EMAIL_SELF_SERVICE_PASSWORD_CHANGE
  if (session.email) return MEMBER_EMAIL_OWN_ALREADY_SET
  return null
}

/** Profilden e-posta eklerken mevcut şifre yanlışsa; diyalog bu metni şifre alanına bağlar (#1449). */
export const WRONG_CURRENT_PASSWORD = "Mevcut şifreniz hatalı."
