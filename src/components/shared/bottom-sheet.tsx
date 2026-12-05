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

/**
 * Tam boy sayfanın üst payı (#1333): <1024px'te modal açıkken toast üst şeritte
 * durur (`TOAST_TOP_LANE_PX`); sayfa o şeridin ALTINDAN başlar, başlık ve kapat
 * düğmesi örtülmez. ≥1024px'te alt sayfa açıkken toast sağ üsttedir (#1332); bugün ≥1024px'te tam boy
 * (`size="full"`) alt sayfa yok, pay `TOP_GAP`. Biri eklenirse üst şerit payı
 * (`TOAST_TOP_LANE_PX`) orada da gerekir. Değerler `className`
 * içinde sabit yazılır (Tailwind dinamik sınıf üretmez); test sayıyı eşler.
 */
const FULL_TOP_GAP_VAR = "var(--bottom-sheet-top-gap)"
const FULL_TOP_GAP_CLASSES =
  "[--bottom-sheet-top-gap:calc(100px+env(safe-area-inset-top))] lg:[--bottom-sheet-top-gap:max(2.5rem,env(safe-area-inset-top)+0.75rem)]"

export type BottomSheetSize = "auto" | "full"

/**
 * Alt sayfa bağlamı (#1099): `null` = alt sayfa dışında; aksi hâlde ekran
 * klavyesinin açık olup olmadığı. İçerik klavye açıkken ikincil blokları
 * (bilgi kartı, kip geçişi) gizleyip yeri asıl girdiye bırakabilir.
 */
const BottomSheetKeyboardContext = React.createContext<boolean | null>(null)

/** Alt sayfa içindeyse klavye durumunu (`true`/`false`), dışındaysa `null` döner. */
export function useBottomSheetKeyboard(): boolean | null {
  return React.useContext(BottomSheetKeyboardContext)
}

/**
 * Alt sayfada klavye açıkken ikincil içeriği gizler (#1099). `display:none` ile
 * gizler, söküp takmaz: içerideki durum (ör. VIN aday listesi) klavye kapanınca
 * aynen geri gelir. Alt sayfa dışında etkisizdir.
 */
export function HideOnSheetKeyboard({ children }: { children: React.ReactNode }) {
  const keyboard = useBottomSheetKeyboard()
  return <div className={keyboard ? "hidden" : undefined}>{children}</div>
}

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
 *
 * Odak kipi (#1099): klavye açıkken telefonda dikey alan çok kısıtlı (~450 px).
 * Açıklama satırı ekran okuyucuya kalır (görsel olarak gizlenir), tutamak ve
 * başlık sıkışır, footer'ın safe-area payı düşer — klavye ev çubuğunu zaten örter.
 * İçerik `useBottomSheetKeyboard()` ile aynı duruma bakabilir.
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
  const keyboard = box?.keyboard ?? false
  React.useEffect(() => {
    if (availableHeight === undefined) return
    const active = document.activeElement
    if (active instanceof HTMLElement && bodyRef.current?.contains(active)) {
      active.scrollIntoView({ block: "nearest" })
    }
  }, [keyboardInset, availableHeight, keyboard])

  const style: React.CSSProperties | undefined = box
    ? {
        bottom: box.bottom > 0 ? `${box.bottom}px` : undefined,
        ...(size === "full"
          ? { height: `calc(${box.available}px - ${FULL_TOP_GAP_VAR})` }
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
          size === "full"
            ? cn("data-[side=bottom]:h-[calc(100dvh-var(--bottom-sheet-top-gap))]", FULL_TOP_GAP_CLASSES)
            : "max-h-[85vh]",
          className,
        )}
        style={style}
        data-keyboard={keyboard ? "open" : undefined}
      >
        {!keyboard && <div className="mx-auto mt-2 mb-1 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25" />}
        <SheetHeader className={cn(keyboard ? "pt-3 pb-2 pr-14" : "pt-2 pb-3 pr-14", hideHeader && "sr-only")}>
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription className={cn(keyboard && "sr-only")}>{description}</SheetDescription>}
        </SheetHeader>
        <BottomSheetKeyboardContext.Provider value={keyboard}>
          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">{children}</div>
          {footer && (
            <div className={cn("shrink-0 border-t border-border", keyboard ? "px-4 py-2" : "p-4 safe-area-bottom")}>
              {footer}
            </div>
          )}
        </BottomSheetKeyboardContext.Provider>
      </SheetContent>
    </Sheet>
  )
}
