"use client"

import { useTransition } from "react"
import { Building2 } from "lucide-react"
import { toast } from "sonner"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

/**
 * Şubeden satın alma yok (#1050): paket ve dönem hesap (ana şube) atölyesine aittir.
 * Kullanıcının ana şubede üyeliği varsa tek dokunuşla geçip /checkout'a döner.
 */
export function BranchCheckoutNotice({
  accountName,
  accountWorkshopId,
  canSwitch,
}: {
  accountName: string
  accountWorkshopId: string
  canSwitch: boolean
}) {
  const [pending, startTransition] = useTransition()

  function switchToAccount() {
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
        window.location.assign("/checkout")
      } catch {
        toast.error("Şube değiştirilemedi.")
      }
    })
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center p-6">
      <Alert role="status" className="flex w-full max-w-lg flex-col gap-4">
        <div className="flex items-start gap-3">
          <Building2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="text-sm">
            <h1 className="text-lg font-semibold text-foreground">Paket ana şubeden yönetilir</h1>
            <p className="mt-1 text-muted-foreground-strong">
              Paket ve dönem {accountName} atölyesine aittir; şubeler bunu otomatik devralır.
              {canSwitch
                ? " Satın alma veya yenileme için ana şubeye geçin."
                : " Satın alma veya yenileme için iş yeri sahibinizle görüşün."}
            </p>
          </div>
        </div>
        {canSwitch && (
          <Button variant="foreground" size="lg" onClick={switchToAccount} disabled={pending}>
            Ana şubeye geç
          </Button>
        )}
      </Alert>
    </div>
  )
}
