"use client"

import * as React from "react"

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { useVisualViewportBox } from "@/hooks/use-visual-viewport-box"
import { cn } from "@/lib/utils"

/**
 * Tam boy alt sayfanın üstte bıraktığı pay: arkadaki sayfa (iş emri bağlamı)
 * görünür kalır; ana ekran uygulamasında (standalone) durum çubuğunun altına iner.
 */
const TOP_GAP = "max(2.5rem, env(safe-area-inset-top) + 0.75rem)"

export type BottomSheetSize = "auto" | "full"

/**
 * Mobil-öncelikli alt sayfa (bottom sheet) — mevcut `Sheet side="bottom"` üzerine.
 * Üstte drag-handle, kaydırılabilir gövde, gerçek `safe-area-bottom` footer'ı.
 *
 * Kontrollü kullanım (open/onOpenChange) ya da `trigger` ile tetikleme destekler.
 *
 * Klavyeye duyarlı (#1092): açıkken `visualViewport`'u izler; ekran klavyesi
 * açılınca sayfanın altı klavyenin üst kenarına oturur ve yüksekliği görünür
 * alanla sınırlanır — alt düğmeler klavyenin arkasında kalmaz.
 *
 * `size`:
 * - `"auto"` (varsayılan): içerik boyunda, en çok `85vh` — kısa seçim sayfaları.
 * - `"full"`: tepeye yakın açılan sabit yükseklik (iOS büyük sayfa kipi). Arama
 *   ya da çok alanlı form gibi klavye açan içerik için: içerik yazdıkça büyüyüp
 *   zıplamaz, klavye açılınca yalnız daralır.
 */
export function BottomSheet({
  open,
  onOpenChange,
  trigger,
  title = "Seçenekler",
  description,
  hideHeader = false,
  children,
  footer,
  className,
  onCloseAutoFocus,
  size = "auto",
}: {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Sheet'i açan eleman (ör. bir Button). */
  trigger?: React.ReactElement
  title?: React.ReactNode
  description?: React.ReactNode
  /** Başlığı görsel olarak gizler ama a11y için DOM'da tutar. */
  hideHeader?: boolean
  children: React.ReactNode
  /** Alttaki yapışkan aksiyon alanı (safe-area dahil). */
  footer?: React.ReactNode
  className?: string
  /** Kapanınca odak dönüşü (`useReturnFocus`); `preventDefault` varsayılanı durdurur. */
  onCloseAutoFocus?: (event: Event) => void
  size?: BottomSheetSize
}) {
  // Kontrolsüz (yalnız `trigger`) kullanımda içerik yalnız açıkken çizilir; izleme
  // pahalı değil (anlık görüntü değişmedikçe yeniden çizim yok).
  const box = useVisualViewportBox(open ?? true)
  const bodyRef = React.useRef<HTMLDivElement>(null)

  // Klavye açılıp sayfa daralınca odaklanan alan görünür kalsın: tarayıcı
  // kaydırmayı daralmadan önce yapmış olabilir.
  const keyboardInset = box?.bottom
  const availableHeight = box?.available
  React.useEffect(() => {
    if (availableHeight === undefined) return
    const active = document.activeElement
    if (active instanceof HTMLElement && bodyRef.current?.contains(active)) {
      active.scrollIntoView({ block: "nearest" })
    }
  }, [keyboardInset, availableHeight])

  const style: React.CSSProperties | undefined = box
    ? {
        bottom: box.bottom > 0 ? `${box.bottom}px` : undefined,
        ...(size === "full"
          ? { height: `calc(${box.available}px - ${TOP_GAP})` }
          : { maxHeight: `min(85vh, calc(${box.available}px - ${TOP_GAP}))` }),
      }
    : undefined

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      <SheetContent
        side="bottom"
        onCloseAutoFocus={onCloseAutoFocus}
        className={cn(
          "gap-0 rounded-t-(--radius-dialog)",
          // Sheet tabanı `data-[side=bottom]:h-auto` verir; eşit özgüllükte ezmek için aynı varyant.
          size === "full" ? "data-[side=bottom]:h-[calc(100dvh-2.5rem)]" : "max-h-[85vh]",
          className,
        )}
        style={style}
      >
        <div className="mx-auto mt-2 mb-1 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25" />
        <SheetHeader className={cn("pt-2 pb-3 pr-14", hideHeader && "sr-only")}>
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-border p-4 safe-area-bottom">
            {footer}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
