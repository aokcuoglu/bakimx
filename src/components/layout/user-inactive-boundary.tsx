"use client"

import { ExitImpersonationButton } from "@/components/layout/exit-impersonation-button"
import { FullPageRecovery } from "@/components/layout/full-page-recovery"
import { USER_INACTIVE_DIGEST } from "@/lib/user-inactive"

/** Hata sınırlarının ayrımı: üretimde yalnız `digest` korunur (#1230). */
export function isUserInactiveError(error: { digest?: string }): boolean {
  return error.digest === USER_INACTIVE_DIGEST
}

// Kararlı işlev (modül düzeyinde): kurtarma efekti her render'da yeniden kurulmasın.
const reloadPage = () => {
  window.location.reload()
  return true
}

/**
 * Tam sayfa yükleme `(app)/layout.tsx`'in pasif kullanıcı bilgi ekranını çalıştırır;
 * layout orada fırlatmaz, ekranı çizer — yeniden yükleme döngüsü olmaz.
 * Yenileme iptal edilirse ya da takılırsa dönen gösterge yerine "Sayfayı yenile"
 * düğmesi çıkar (#1309); izleyici bir kez daha yeniler. Yanında "Taklitten çık" durur
 * (#1345): bu sınıra yalnız taklitte gelinir (`UserInactiveError` yalnız
 * `impersonatorAdminId` varken fırlar).
 */
export function UserInactiveBoundary() {
  return (
    <FullPageRecovery
      title="Kullanıcı devre dışı"
      message="Taklit edilen kullanıcının hesabı devre dışı bırakıldı."
      recover={reloadPage}
      onExit={reloadPage}
      exitLabel="Sayfayı yenile"
      stalledMessage="Sayfa yenilenemedi. Tekrar denemek için düğmeyi kullanın."
      secondaryAction={<ExitImpersonationButton />}
    />
  )
}
