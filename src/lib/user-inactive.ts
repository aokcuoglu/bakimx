/**
 * Taklit edilen kullanıcı pasifken sayfa verisi yüklenmez (#1230): `getAppData`
 * bunu fırlatır, `(app)/error.tsx` tam sayfa yüklemeyle layout'un bilgi ekranına
 * yollar. Yönlendirme DEĞİL — login'e atmak yöneticinin oturumunu kapatırdı.
 */
export const USER_INACTIVE_DIGEST = "USER_INACTIVE_IMPERSONATED"

export class UserInactiveError extends Error {
  readonly code = "user_inactive"
  readonly digest = USER_INACTIVE_DIGEST
  constructor() {
    super("Taklit edilen kullanıcı devre dışı.")
    this.name = "UserInactiveError"
  }
}
