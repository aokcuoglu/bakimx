import { stopImpersonation } from "@/app/admin/impersonation-actions"
import { Button } from "@/components/ui/button"

/**
 * Pasif kullanıcı ekranlarında taklidi bitirme yolu (#1345). Bantla (`ImpersonationBanner`)
 * aynı action: oturum satırını kapatır, denetim kaydı yazar, `/admin`'e döner. Yalnız taklit
 * oturumunda erişilen yüzeylerde çizilir (`(app)/data.ts` `UserInactiveError`ı yalnız
 * `impersonatorAdminId` varken fırlatır; layout bilgi ekranını yalnız o dalda çizer).
 */
export function ExitImpersonationButton() {
  return (
    <form action={stopImpersonation}>
      <Button type="submit" variant="outline">
        Taklitten çık
      </Button>
    </form>
  )
}
