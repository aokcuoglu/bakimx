import { randomBytes, createHash } from "node:crypto"
import type { UserRole } from "@prisma/client"
import { actorCan, parsePermissions } from "@/lib/roles"
import { canEditMemberEmail } from "@/lib/member-email-rules"
import { MEMBER_EMAIL_VERIFICATION_TTL_DAYS } from "@/lib/validations/member-email"

/**
 * Ekip üyesine eklenen e-postanın doğrulaması (#1447) — saf yardımcılar.
 *
 * Doğrulanmamış adres `User.email`'e YAZILMAZ: `MemberEmailVerification`
 * satırında bekler, üye bağlantıya tıklayınca `User.email`'e taşınır. Böylece
 * giriş, şifre sıfırlama ve rol kuralı (BAK-40) yalnız doğrulanmış adresi görür.
 *
 * Ham token yalnız e-postadaki bağlantıda durur; veritabanında `sha256(token)`
 * (hex) saklanır — `src/lib/invite.ts` ile aynı desen. Prisma yok: karar mantığı
 * `@/lib/db` sahtelenmeden test edilir (repo-guardrails §7).
 */

export { MEMBER_EMAIL_VERIFICATION_TTL_DAYS }
export const MEMBER_EMAIL_VERIFICATION_TTL_MS = MEMBER_EMAIL_VERIFICATION_TTL_DAYS * 24 * 60 * 60 * 1000

export const MEMBER_EMAIL_VERIFICATION_NOT_FOUND = "Bekleyen bir e-posta doğrulaması yok."
export const MEMBER_EMAIL_PENDING_VERIFICATION =
  "Bu adres bir üye için doğrulama bekliyor. Önce doğrulamayı iptal edin."

/** Doğrulama sayfası ve onay ucunun kullanıcıya gösterdiği metinler. */
export const CONFIRM_MEMBER_EMAIL_MESSAGES = {
  invalid: "Bu doğrulama bağlantısı geçersiz ya da daha önce kullanılmış.",
  expired:
    "Bu doğrulama bağlantısının süresi dolmuş. Profil sayfanızdan ya da iş yerinizden yeni bir doğrulama bağlantısı isteyin.",
  stale:
    "Bu bağlantı artık geçerli değil: hesabınızın e-posta adresi bu arada değişti. Gerekirse profil sayfanızdan ya da iş yerinizden yeni bir bağlantı isteyin.",
  email_taken:
    "Bu e-posta adresi başka bir hesaba bağlandı. Farklı bir adres ekleyin ya da iş yerinizden eklemesini isteyin.",
  revoked:
    "Bu bağlantı artık geçerli değil: isteği açan kişinin yetkisi ya da hesabınızın rolü bu arada değişti. Gerekirse iş yerinizden yeni bir doğrulama bağlantısı isteyin.",
} as const

export type ConfirmMemberEmailFailure = keyof typeof CONFIRM_MEMBER_EMAIL_MESSAGES
export type ConfirmMemberEmailDecision = "ok" | ConfirmMemberEmailFailure

export function hashMemberEmailToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export function generateMemberEmailToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url")
  return { token, tokenHash: hashMemberEmailToken(token) }
}

export function memberEmailVerificationExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + MEMBER_EMAIL_VERIFICATION_TTL_MS)
}

export function isMemberEmailVerificationExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() <= now.getTime()
}

/** E-postadaki mutlak doğrulama adresi. `appUrl` sunucu yapılandırmasından gelir. */
export function buildMemberEmailVerificationUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/$/, "")}/confirm-email/${token}`
}

export type PendingVerificationState = "none" | "pending" | "expired"

/** Ekip listesindeki rozet: bekleyen satır yoksa `none`. */
export function pendingVerificationState(
  row: { expiresAt: Date } | null | undefined,
  now: Date = new Date()
): PendingVerificationState {
  if (!row) return "none"
  return isMemberEmailVerificationExpired(row.expiresAt, now) ? "expired" : "pending"
}

export type ConfirmMemberEmailInput = {
  row: { userId: string; email: string; previousEmail: string | null; expiresAt: Date } | null
  /** Hedef kullanıcının ŞU ANKİ `User.email`'i. */
  currentUserEmail: string | null
  /** Bekleyen adresi şu an taşıyan kullanıcının kimliği (varsa). */
  emailOwnerId: string | null
  now?: Date
}

/**
 * Bağlantı onaylanabilir mi?
 *
 * - `stale`: istekten bu yana kullanıcının e-postası değişti (ör. destek
 *   konsolu doğrudan yazdı) — eski bağlantı yeni adresin üzerine yazmamalı.
 * - `email_taken`: adres bu arada başka bir hesaba bağlandı (`User.email` tekil).
 */
export function evaluateConfirmMemberEmail({
  row,
  currentUserEmail,
  emailOwnerId,
  now = new Date(),
}: ConfirmMemberEmailInput): ConfirmMemberEmailDecision {
  if (!row) return "invalid"
  if (isMemberEmailVerificationExpired(row.expiresAt, now)) return "expired"
  if ((currentUserEmail ?? null) !== (row.previousEmail ?? null)) return "stale"
  if (emailOwnerId && emailOwnerId !== row.userId) return "email_taken"
  return "ok"
}

/** Ekip ayarlarından yeniden gönderme reddi: istek artık onaylanamaz (#1484). */
export const MEMBER_EMAIL_REQUEST_REVOKED =
  "Bu doğrulama isteği artık geçerli değil: isteği açan kişinin yetkisi ya da üyenin durumu değişti. Gerekirse yeni bir e-posta isteği açın."

export type RequesterRecord = {
  isActive: boolean
  /** `User.workshopId` / `User.role` son etkin atölyeyi yansıtır (şube geçişinde yeniden yazılır). */
  workshopId: string
  role: UserRole
  team: { workshopId: string; permissions: string[] } | null
  memberships: { workshopId: string; role: UserRole; isActive: boolean }[]
}

export type RequesterAuthorityInput = {
  /** İstek kullanıcının kendi profilinden geldi (#1449) — bu denetim uygulanmaz. */
  selfInitiated: boolean
  /** Hedef üyenin ŞU ANKİ atölyesi, rolü ve aktifliği. */
  target: { workshopId: string; role: UserRole; isActive: boolean }
  /** İsteği açanın ŞU ANKİ kaydı; yok/silinmişse `null`. */
  requester: RequesterRecord | null
}

/**
 * Başkası tarafından açılmış isteğin onay anında hâlâ meşru olup olmadığı (#1484).
 *
 * İstek anındaki kapı `requireWritableWorkshop("team.manage")` + rütbe kuralıdır
 * (`canEditMemberEmail`); ikisi de zamanla bozulabilir. Isteyenin ETKİN yetkisi
 * HEDEFİN atölyesinde çözülür: aktif üyelik rolü (yoksa yalnız `User` aynı
 * atölyedeyse `User.role`) ve oturum açma ile aynı biçimde (`toAuthUser`) ekip
 * izinleri. Fail-closed: bilinmeyen isteyen, pasif hesap/üyelik/hedef ya da tutmayan
 * herhangi bir koşul `revoked`.
 */
export function evaluateRequesterAuthority({
  selfInitiated,
  target,
  requester,
}: RequesterAuthorityInput): "ok" | "revoked" {
  if (selfInitiated) return "ok"
  if (!target.isActive) return "revoked"
  if (!requester || !requester.isActive) return "revoked"

  const membership = requester.memberships.find((m) => m.workshopId === target.workshopId)
  if (membership && !membership.isActive) return "revoked"
  // Hedef atölye oturumun da atölyesiyse canlı oturum `User.role`ü görür: üyelik
  // satırı (#1443 öncesi yukarı kaymış olabilir) ve `User.role` İKİSİ de geçmeli.
  const sameWorkshop = requester.workshopId === target.workshopId
  const roles: UserRole[] = []
  if (membership) roles.push(membership.role)
  if (sameWorkshop || !membership) {
    if (!sameWorkshop) return "revoked"
    roles.push(requester.role)
  }

  const teamPermissions =
    requester.team && requester.team.workshopId === target.workshopId
      ? parsePermissions(requester.team.permissions)
      : null
  for (const role of roles) {
    if (!actorCan({ role, teamPermissions }, "team.manage")) return "revoked"
    if (!canEditMemberEmail(role, target.role)) return "revoked"
  }
  return "ok"
}
