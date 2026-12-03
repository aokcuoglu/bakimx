import type { UserRole } from "@prisma/client"

/**
 * Kapalı şubede kalmış oturumun kurtarma kararı (#1210). Saf mantık: veritabanı
 * yok; layout karar için gereken olguları toplar, burası ne yapılacağını söyler.
 *
 * - taklit (impersonation) + etkin şube kapalı → salt-okunur bilgi (oturum değişmez)
 * - pasif hesap + şube kapalı → çıkış; pasif hesap + açık şube → dokunma (çağıran
 *   karar verir, #1230: taklitte bilgi ekranı, gerçek kullanıcı `session_inactive` ile çıkış)
 * - etkin şube kapalı, ya da çerez kapalı şubeyi gösteriyor (etkin şube ev
 *   atölyesine düşmüştür): 0 açık üyelik → çıkış, 1 → otomatik geçiş, 2+ → seçim
 * - aksi hâlde dokunma
 */
export type OpenMembership = { workshopId: string; role: UserRole }

export type ClosedSessionRecovery =
  | { kind: "none" }
  | { kind: "readonly" }
  | { kind: "auto"; workshopId: string; role: UserRole }
  | { kind: "pick" }
  | { kind: "logout" }

export function planClosedSessionRecovery(input: {
  isActive: boolean
  impersonating: boolean
  effectiveWorkshopId: string
  effectiveRole: UserRole
  effectiveClosed: boolean
  staleSessionClosed: boolean
  openMemberships: OpenMembership[]
}): ClosedSessionRecovery {
  if (input.impersonating) {
    return input.effectiveClosed ? { kind: "readonly" } : { kind: "none" }
  }
  if (!input.isActive) {
    return input.effectiveClosed ? { kind: "logout" } : { kind: "none" }
  }
  if (!input.effectiveClosed && !input.staleSessionClosed) return { kind: "none" }

  const open = input.openMemberships
  if (open.length >= 2) return { kind: "pick" }
  if (open.length === 1) return { kind: "auto", workshopId: open[0].workshopId, role: open[0].role }
  return input.effectiveClosed
    ? { kind: "logout" }
    : { kind: "auto", workshopId: input.effectiveWorkshopId, role: input.effectiveRole }
}

/**
 * Kurtarmanın yapıldığı adres (#1231). Oturumlu `/` istemi ana rotaya gider ve
 * `(app)` layout'u `planClosedSessionRecovery` ile çıkış/geçiş/seçim kararını verir.
 */
export const CLOSED_SESSION_RECOVERY_PATH = "/"

/**
 * `(app)` layout'u dışındaki yüzeyler (`/checkout`, `/onboarding`) kapalı şube
 * oturumunda KARAR VERMEZ (#1231): yalnız devretmek gerekip gerekmediğini sorar ve
 * gerekiyorsa `CLOSED_SESSION_RECOVERY_PATH`e yönlendirir; çıkış/otomatik geçiş/seçim
 * kararını layout planlayıcısı verir. Aksi hâlde bu sayfalar ya çıkmaz bir hata
 * ekranında ya da "devre dışı" girişinde kalırdı.
 *
 * - bayat çerez (kapatılmış şubeyi gösteriyor) → devret
 * - pasif hesap + ev atölyesi kapalı → devret (layout çıkışın nedenini doğru yazar)
 * - etkin şube satırı kapalı → devret
 */
export function closedSessionNeedsLayoutRecovery(
  user: { isActive: boolean; staleClosedSession?: boolean; homeWorkshopClosed?: boolean },
  effectiveWorkshop?: { closedAt: Date | null } | null,
): boolean {
  if (user.staleClosedSession) return true
  if (!user.isActive && user.homeWorkshopClosed) return true
  return Boolean(effectiveWorkshop?.closedAt)
}
