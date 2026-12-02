"use client"

import Link from "next/link"
import { Copy, Landmark, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { formatMinor } from "@/lib/billing/pricing"
import { isHavaleConfigured, type HavaleInfo } from "@/lib/billing/provider"

/** Görüntü için 4'lü gruplar; kopyalanan değer boşluksuz kalır. */
export function groupIban(iban: string): string {
  return iban.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim()
}

async function copyText(value: string, success: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.success(success)
  } catch {
    toast.error("Kopyalanamadı. Metni seçip kopyalayabilirsiniz.")
  }
}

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

  return (
    <div className="space-y-3 rounded-md bg-muted p-4 text-left text-sm">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Landmark className="size-4 text-primary" /> Havale / EFT ile ödeme
      </div>
      <p className="text-muted-foreground-strong">
        Tutar: <span className="font-semibold text-foreground">{formatMinor(amountMinor)}</span>
      </p>
      {configured ? (
        <>
          <p className="text-muted-foreground-strong">
            Alıcı: <span className="text-foreground">{havale.accountTitle}</span>
          </p>
          <p className="text-muted-foreground-strong">
            Banka: <span className="text-foreground">{havale.bank}</span>
          </p>
          <div className="space-y-2">
            <p className="text-muted-foreground-strong">IBAN</p>
            <p className="select-all break-words font-mono text-base font-medium tabular-nums text-foreground">
              {groupIban(havale.iban)}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="IBAN'ı kopyala"
              onClick={() => copyText(havale.iban.replace(/\s+/g, ""), "IBAN kopyalandı.")}
            >
              <Copy /> Kopyala
            </Button>
          </div>
        </>
      ) : (
        <Alert variant="warning">
          <TriangleAlert />
          <AlertDescription>
            Banka bilgisi şu an görüntülenemiyor. Ödemeyi yapmadan önce{" "}
            <Link href="/contact-us" className="font-medium underline">
              destek ekibimizle iletişime geçin
            </Link>
            .
          </AlertDescription>
        </Alert>
      )}
      <div className="space-y-2">
        <p className="text-muted-foreground-strong">
          Havale açıklamasına şu referansı yazın:
        </p>
        <p className="select-all font-mono text-base font-semibold tabular-nums text-foreground">{reference}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Açıklamayı kopyala"
          onClick={() => copyText(reference, "Açıklama kopyalandı.")}
        >
          <Copy /> Kopyala
        </Button>
      </div>
    </div>
  )
}
