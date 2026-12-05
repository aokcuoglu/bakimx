/**
 * Kimlik kapısı hata sınıfları. `@/lib/auth` içinden bağımsız tutulur: API hata
 * çevirisi (`api-errors.ts`) bunları `@/lib/auth`'u (db, oturum) yüklemeden
 * tanıyabilsin. `auth.ts` aynı adlarla yeniden dışa aktarır.
 */
/** Oturum yok / çözülemedi. API katmanında 401'e eşlenir. */
export class UnauthenticatedError extends Error {
  readonly code = "unauthenticated"
  constructor() {
    super("Unauthorized")
    this.name = "UnauthenticatedError"
  }
}

/** Oturum geçerli ama koltuk pasifleştirilmiş. Kimlik bilinir, erişim yasak: 403. */
export class AccountDeactivatedError extends Error {
  readonly code = "account_inactive"
  constructor() {
    super("Hesabınız devre dışı bırakılmıştır.")
    this.name = "AccountDeactivatedError"
  }
}

export class PasswordChangeRequiredError extends Error {
  readonly code = "password_change_required"
  constructor() {
    super("Devam etmeden önce geçici şifrenizi değiştirmeniz gerekiyor.")
    this.name = "PasswordChangeRequiredError"
  }
}

export class InternalWorkshopAccessError extends Error {
  readonly code = "internal_account"
  constructor() {
    super("İç operasyon hesabı iş yeri uygulamasına erişemez.")
    this.name = "InternalWorkshopAccessError"
  }
}

/**
 * Geçici şifre kapısının SUNUCU tarafı (BAK-37). Bağımlılıksız tutulur ki
 * `@/lib/auth`ı kısmen `mock.module` eden testler bu kapıyı kullanan route'ları
 * kırmasın; `auth.ts` aynı adla yeniden dışa aktarır. Gerekçe: `auth.ts`.
 */
export function assertPasswordChanged(user: {
  mustChangePassword: boolean
  impersonatorAdminId?: string | null
}): void {
  // Kurucu impersonation'ı muaf: kilitli hesabı incelerken kurucunun elini
  // bağlamaz, zaten kendi salt-okunur bayrağıyla sınırlı.
  if (user.mustChangePassword && !user.impersonatorAdminId) {
    throw new PasswordChangeRequiredError()
  }
}

/**
 * Veritabanı rolü usta/çırak/personel olan kullanıcı, teknisyene açık olmayan bir
 * `/api` ucuna (bayat yönetici çerezi dahil) istek attı (#1497). API'de 403.
 * Doğrudan kimlik kapısını çağıran route'lar `code: "role_forbidden"` döner; kapıyı
 * `gateActionError` üzerinden action'a devreden route'lar `permission_denied` döner.
 * İkisi de 403'tür.
 */
export class TechnicianApiForbiddenError extends Error {
  readonly code = "role_forbidden"
  constructor() {
    super("Bu işlem için yetkiniz yok.")
    this.name = "TechnicianApiForbiddenError"
  }
}
