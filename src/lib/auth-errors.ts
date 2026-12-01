/**
 * Kimlik kapısı hata sınıfları. `@/lib/auth` içinden bağımsız tutulur: API hata
 * çevirisi (`api-errors.ts`) bunları `@/lib/auth`'u (db, oturum) yüklemeden
 * tanıyabilsin. `auth.ts` aynı adlarla yeniden dışa aktarır.
 */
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
