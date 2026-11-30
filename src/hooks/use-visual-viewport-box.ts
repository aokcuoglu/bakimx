"use client"

import { useSyncExternalStore } from "react"

/**
 * Klavyeye duyarlı alt sayfa için görünür alan ölçüsü (#1092).
 *
 * iOS Safari ve Android Chrome (varsayılan `interactive-widget=resizes-visual`)
 * ekran klavyesi açılınca **yerleşim** görünüm alanını küçültmez; yalnız
 * `visualViewport` daralır. `position: fixed; bottom: 0` olan bir alt sayfa bu
 * yüzden klavyenin arkasında kalır. Global viewport ayarını değiştirmek (tüm
 * sayfaların klavyede yeniden yerleşmesi) yerine yalnız alt sayfa görünür alanı
 * izler: altını klavyenin üst kenarına oturtur, yüksekliğini görünür alanla sınırlar.
 */
export type ViewportMetrics = {
  /** Yerleşim görünüm alanı yüksekliği (`documentElement.clientHeight`). */
  layoutHeight: number
  /** `visualViewport.height` — klavye açıkken daralır. */
  visualHeight: number
  /** `visualViewport.offsetTop` — iOS odaklanan alanı göstermek için görünür alanı kaydırır. */
  visualOffsetTop: number
}

export type SheetViewportBox = {
  /** Alt sayfanın yerleşim alanının altından ne kadar yukarıda duracağı (klavye payı). */
  bottom: number
  /** Alt sayfanın kullanabileceği en büyük yükseklik (görünür alan). */
  available: number
  /**
   * Ekran klavyesi açık mı (#1099). Görünür alan yerleşim alanından belirgin
   * biçimde kısaysa klavye vardır — iOS görünür alanı kaydırsa (`offsetTop`)
   * bile yükseklik farkı değişmez, bu yüzden `bottom`'a değil yüksekliklere bakılır.
   */
  keyboard: boolean
}

/**
 * Klavye sayılacak en küçük yükseklik farkı (px). Telefon klavyeleri ~260 px'in
 * altına inmez; Safari'nin adres çubuğu daralıp genişlerken oluşan ~50-100 px'lik
 * oynama klavye sayılmamalı.
 */
export const KEYBOARD_MIN_INSET = 150

/** Saf çekirdek: görünür alanın altı ile yerleşim alanının altı arasındaki fark klavyedir. */
export function sheetViewportBox(metrics: ViewportMetrics): SheetViewportBox {
  const visibleBottom = metrics.visualOffsetTop + metrics.visualHeight
  return {
    bottom: Math.max(0, Math.round(metrics.layoutHeight - visibleBottom)),
    available: Math.max(0, Math.round(metrics.visualHeight)),
    keyboard: metrics.layoutHeight - metrics.visualHeight >= KEYBOARD_MIN_INSET,
  }
}

function subscribe(onChange: () => void) {
  const vv = window.visualViewport
  vv?.addEventListener("resize", onChange)
  vv?.addEventListener("scroll", onChange)
  window.addEventListener("resize", onChange)
  return () => {
    vv?.removeEventListener("resize", onChange)
    vv?.removeEventListener("scroll", onChange)
    window.removeEventListener("resize", onChange)
  }
}

const noopSubscribe = () => () => {}

// Anlık görüntü ilkel bir dize: useSyncExternalStore her çağrıda aynı değeri
// görmeli, nesne döndürmek sonsuz yeniden çizim üretir.
function getSnapshot(): string {
  const vv = window.visualViewport
  if (!vv) return ""
  const box = sheetViewportBox({
    layoutHeight: document.documentElement.clientHeight,
    visualHeight: vv.height,
    visualOffsetTop: vv.offsetTop,
  })
  return `${box.bottom}:${box.available}:${box.keyboard ? 1 : 0}`
}

const emptySnapshot = () => ""

/**
 * `active` iken görünür alanı izler; kapalıyken, sunucuda ya da `visualViewport`
 * olmayan tarayıcıda `null` döner (alt sayfa CSS varsayılanına düşer).
 */
export function useVisualViewportBox(active: boolean): SheetViewportBox | null {
  const snapshot = useSyncExternalStore(
    active ? subscribe : noopSubscribe,
    active ? getSnapshot : emptySnapshot,
    emptySnapshot,
  )
  if (!snapshot) return null
  const [bottom, available, keyboard] = snapshot.split(":").map(Number)
  return { bottom, available, keyboard: keyboard === 1 }
}
