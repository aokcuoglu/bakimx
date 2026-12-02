"use client"

import { Copy, Landmark } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { formatMinor } from "@/lib/billing/pricing"
import { isHavaleConfigured, type HavaleInfo } from "@/lib/billing/provider"

// DonePanel (satın alma sonrası) ve kilitli /checkout bekleyen havale kartı aynı kutuyu
// çizer; bilgi kaynağı getHavaleInstructions()'tır (#1326).
export function HavaleDetails({
  havale,
  reference,
  amountMinor,
}: {
  havale: HavaleInfo
  reference: string
  amountMinor: number
}) {
  const configured = isHavaleConfigured(havale)

  async function copyIban() {
    try {
      await navigator.clipboard.writeText(havale.iban)
      toast.success("IBAN kopyalandı.")
    } catch {
      toast.error("Kopyalanamadı. IBAN'ı seçip kopyalayabilirsiniz.")
    }
  }

  return (
    <div className="space-y-1.5 rounded-lg border bg-muted/40 p-4 text-left text-sm">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Landmark className="size-4 text-primary" /> Havale / EFT ile ödeme
      </div>
      <p className="text-muted-foreground">
        Tutar: <span className="font-semibold text-foreground">{formatMinor(amountMinor)}</span>
      </p>
      <p className="text-muted-foreground">
        Alıcı: <span className="text-foreground">{havale.accountTitle}</span>
      </p>
      <div className="flex items-center gap-1 text-muted-foreground">
        <span className="min-w-0 break-all">
          IBAN: <span className="font-mono text-foreground">{havale.iban}</span>
        </span>
        {configured && (
          <Button type="button" variant="ghost" size="icon-xs" aria-label="IBAN'ı kopyala" onClick={copyIban}>
            <Copy />
          </Button>
        )}
      </div>
      <p className="text-muted-foreground">
        Banka: <span className="text-foreground">{havale.bank}</span>
      </p>
      <p className="text-muted-foreground">
        Açıklama: <span className="font-semibold text-foreground">{reference}</span>
      </p>
      <p className="pt-1 text-xs text-muted-foreground">
        Lütfen açıklama kısmına <span className="font-semibold">{reference}</span> referansını yazın.
      </p>
      {!configured && (
        <p className="pt-1 text-xs text-muted-foreground">
          Banka bilgisi şu an görüntülenemiyor. Lütfen destek ekibimizle iletişime geçin.
        </p>
      )}
    </div>
  )
}
