import { UserX } from "lucide-react"

/**
 * Taklit edilen kullanıcı pasifken sayfa yerine gösterilir (#1230). Yönetici
 * oturumu çıkışa gönderilmez: bant (`ImpersonationBanner`) ile birlikte çizilir,
 * taklidi bitirme yolu bantta kalır.
 */
export function UserInactiveScreen() {
  return (
    <div className="min-h-dvh bg-muted px-4 py-10">
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-warning/10">
          <UserX className="size-7 text-warning-strong" aria-hidden="true" />
        </div>
        <div role="status" aria-live="polite" className="space-y-2">
          <h1 className="text-lg font-semibold text-foreground">Kullanıcı devre dışı</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Taklit ettiğiniz kullanıcının hesabı devre dışı bırakıldı; veri görüntülenemez. Üstteki
            bantta bulunan Çık düğmesiyle taklidi bitirebilirsiniz.
          </p>
        </div>
      </div>
    </div>
  )
}
