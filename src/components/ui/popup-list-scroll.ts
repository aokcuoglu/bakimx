/**
 * Radix modal (Dialog / Sheet / AlertDialog) içinde açılan Base UI listelerinin
 * (Combobox, Autocomplete) kaydırılabilmesi (#1141).
 *
 * Neden gerekli: Radix Dialog kaydırmayı `react-remove-scroll` ile kilitler —
 * document üzerinde `wheel` ve `touchmove` dinler, hedef diyalog içeriğinde
 * (`shards: [contentRef]`, `@radix-ui/react-dialog/dist/index.mjs:116`) değilse
 * `preventDefault` eder (`react-remove-scroll/dist/es2015/SideEffect.js:103-110`).
 * Base UI popup'ı `body`'ye portal'lanır, yani diyaloğun DIŞINDA sayılır: listede
 * parmakla/tekerlekle yapılan her kaydırma iptal ediliyordu (telefonda Parça ekle
 * alt sayfasında ilk 3-4 sonuçtan sonrasına ulaşılamıyordu).
 *
 * Çare: olay kaydırılabilir bir listenin içinden geliyorsa popup'ta yayılımını
 * durdururuz; document'taki kilit dinleyicisi onu hiç görmez ve tarayıcı listeyi
 * doğal olarak kaydırır. Liste dışındaki alanlar (başlık, eylemler) ve taşmayan
 * listeler kilidin altında kalır — arka plan sayfası yine kaymaz. Listenin
 * kenarında zincirlenmeyi `overscroll-contain` keser.
 *
 * Yan etki yok: document'taki capture dinleyicileri (Base UI `useDismiss`, React
 * kökü) olaydan önce çalışır; Base UI listede bubble-fazı `wheel`/`touchmove`
 * handler'ı kullanmaz.
 */

export const POPUP_LIST_SELECTOR = '[data-slot="combobox-list"],[data-slot="autocomplete-list"]'

type ClosestCapable = { closest: (selector: string) => unknown }
type ScrollBox = { scrollHeight: number; clientHeight: number }

/** Olay, içeriği taşan (gerçekten kaydırılabilir) bir popup listesinin içinden mi geliyor? */
export function isInScrollablePopupList(target: unknown): boolean {
  if (!target || typeof (target as Partial<ClosestCapable>).closest !== "function") return false
  const list = (target as ClosestCapable).closest(POPUP_LIST_SELECTOR) as ScrollBox | null
  return list != null && list.scrollHeight > list.clientHeight
}

const SCROLL_EVENTS = ["wheel", "touchmove"] as const

/**
 * Popup elemanına verilen ref: kaydırılabilir listedeki kaydırma olaylarını
 * modal kaydırma kilidine ulaşmadan durdurur. React 19 ref temizliği döndürür.
 */
export function letPopupListScrollInModal(node: HTMLElement | null): (() => void) | undefined {
  if (!node) return undefined
  const passThrough = (event: Event) => {
    if (isInScrollablePopupList(event.target)) event.stopPropagation()
  }
  for (const type of SCROLL_EVENTS) node.addEventListener(type, passThrough, { passive: true })
  return () => {
    for (const type of SCROLL_EVENTS) node.removeEventListener(type, passThrough)
  }
}
