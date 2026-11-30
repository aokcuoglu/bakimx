import { CloudOff } from "lucide-react"
import { GETIRBAKIM_SOURCE_LABEL } from "@/lib/parts/getirbakim/labels"
import { cn } from "@/lib/utils"

/**
 * GetirBakım'a ulaşılamadığında (401/5xx/zaman aşımı/ağ hatası) arama
 * listesinde çıkan kısa not (#1155). "Sonuç yok"tan ayrışsın diye var: sessizce
 * boş kalan bir grup, atölyeye "bu parça GetirBakım'da yok" dedirtirdi.
 */
export function GetirbakimUnavailableNote({ className }: { className?: string }) {
  return (
    <p
      role="status"
      className={cn("flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground", className)}
    >
      <CloudOff className="size-4 shrink-0" aria-hidden />
      <span>{GETIRBAKIM_SOURCE_LABEL}&apos;a şu an ulaşılamıyor</span>
    </p>
  )
}
