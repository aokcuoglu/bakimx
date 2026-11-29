"use client"

import { useState, useTransition } from "react"
import { Building2, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { logoutAction } from "@/app/(site)/(auth)/login/actions"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { getSupportWhatsAppUrl } from "@/lib/support-whatsapp"

/**
 * Şubeden satın alma yok (#1050): paket ve dönem hesap (ana şube) atölyesine aittir.
 * Kullanıcının ana şubede üyeliği varsa tek dokunuşla geçip /checkout'a döner;
 * yoksa çıkış yapabilir.
 */
export function BranchCheckoutNotice({
  accountName,
  accountWorkshopId,
  canSwitch,
  branchLapsed = false,
  branchName,
}: {
  accountName: string | null
  accountWorkshopId: string
  canSwitch: boolean
  /** Şubenin dönemi bitmiş ama hesap atölyesi erişimde (#1096). */
  branchLapsed?: boolean
  branchName?: string
}) {
  const [pending, startTransition] = useTransition()
  const [redirecting, setRedirecting] = useState(false)
  const busy = pending || redirecting

  function switchToAccount() {
    if (busy) return
    startTransition(async () => {
      try {
        const res = await fetch("/api/branches/switch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workshopId: accountWorkshopId }),
        })
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) {
          toast.error(body.error || "Şube değiştirilemedi.")
          return
        }
        setRedirecting(true)
        window.location.assign(branchLapsed ? "/dashboard" : "/checkout")
      } catch {
        toast.error("Şube değiştirilemedi.")
      }
    })
  }

  const title = branchLapsed ? "Bu şubeye şu an giriş yapılamıyor" : "Paket ana şubeden yönetilir"
  const supportHref = getSupportWhatsAppUrl(
    `Merhaba, şubemizin paket dönemi güncellenmemiş, şubeye giriş yapamıyoruz. Şube: ${branchName ?? ""}${accountName ? `, Ana şube: ${accountName}` : ""}`,
  )

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 p-6">
      <h1 className="sr-only">{title}</h1>
      <Alert role="status" className="w-full max-w-lg">
        <Building2 aria-hidden="true" />
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>
          {branchLapsed ? (
            <>
              {`Ana şubenin${accountName ? ` (${accountName})` : ""} paketi aktif, ancak bu şubenin paket dönemi güncellenmemiş.`}
              {canSwitch
                ? " Ana şubeye geçerek çalışmaya devam edebilirsiniz. Şubenin yeniden açılması için destek ekibimize yazın."
                : " İş yeri sahibinize haber verin."}
            </>
          ) : (
            <>
              {accountName ? `Paket ana şubeye (${accountName}) aittir` : "Paket ana şubeye aittir"}; şubeler bunu otomatik
              devralır.
              {canSwitch
                ? " Satın alma veya yenileme için ana şubeye geçin."
                : " Satın alma veya yenileme için iş yeri sahibinizle görüşün."}
            </>
          )}
        </AlertDescription>
      </Alert>
      <div className="flex w-full max-w-lg flex-col gap-2">
        {canSwitch && (
          <Button variant="foreground" size="lg" onClick={switchToAccount} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}Ana şubeye geç
          </Button>
        )}
        {branchLapsed && canSwitch && (
          <Button asChild size="lg" variant="outline">
            <a href={supportHref} target="_blank" rel="noopener noreferrer">
              Destekle iletişime geç
              <span className="sr-only"> (WhatsApp, yeni sekmede açılır)</span>
            </a>
          </Button>
        )}
        <form action={logoutAction} className="contents">
          <Button type="submit" variant="outline" size="lg" disabled={busy}>
            Çıkış yap
          </Button>
        </form>
      </div>
    </div>
  )
}
