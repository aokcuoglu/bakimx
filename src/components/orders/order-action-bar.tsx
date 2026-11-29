"use client"

import { useEffect, useRef, type RefObject } from "react"
import { detail } from "@/components/orders/order-detail-surface"
import { OrderQuickActions } from "@/components/orders/order-quick-actions"
import { OrderSectionNav } from "@/components/orders/order-section-nav"
import type { OrderSectionId } from "@/lib/orders/detail-sections"
import type { OrderQuickAction } from "@/lib/orders/quick-actions"

/**
 * Tek kolonda yapışkan işlem şeridi (#1143): üstte hızlı işlemler, altta bölüm
 * çipleri. Üstte ve altta yapışkan (`.bar`): sayfanın her yerinde ikisi de
 * görünür. İki kolonda gizli; orada hızlı işlemler `OrderQuickRow`da, bağlam rayda.
 *
 * Şeridin yüksekliği hızlı işlem sayısına ve yazı ölçeğine göre değişir; bölüm
 * kaydırmasının hedefi (`.section` `scroll-margin-top`) şeridin altında kalsın
 * diye ölçülen yükseklik sayfa köküne `--chips-h` olarak yazılır.
 */
export function OrderActionBar({
  rootRef,
  actions,
  onAction,
  onNavigate,
}: {
  /** Bölüm bloklarını (`[data-section]`) içeren sayfa kökü. */
  rootRef: RefObject<HTMLElement | null>
  actions: readonly OrderQuickAction[]
  onAction: (action: OrderQuickAction, opener: HTMLElement) => void
  onNavigate: (id: OrderSectionId) => void
}) {
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bar = barRef.current
    const root = rootRef.current
    if (!bar || !root || typeof ResizeObserver === "undefined") return
    const write = () => {
      // Gizliyken (iki kolon) 0 ölçülür; orada `.layout` --chips-h'yi `--quick-h`tan alır.
      root.style.setProperty("--chips-h", `${Math.ceil(bar.getBoundingClientRect().height)}px`)
    }
    write()
    const observer = new ResizeObserver(write)
    observer.observe(bar)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--chips-h")
    }
  }, [rootRef])

  return (
    <div ref={barRef} className={detail.bar}>
      <OrderQuickActions actions={actions} onAction={onAction} layout="dock" />
      <OrderSectionNav rootRef={rootRef} onNavigate={onNavigate} />
    </div>
  )
}

/**
 * İki kolonda yapışkan hızlı işlem satırı (#1154): başlığın altındaki satır
 * kaydırınca üst barın altında kalır (`.quickRow`). Tek kolonda gizli (işlemler
 * `OrderActionBar`da). Satırın ölçülen yüksekliği sayfa köküne `--quick-h`
 * olarak yazılır: iki kolonda `.layout` bunu `--chips-h` yapar (bölüm kaydırma
 * hedefi satırın altında kalır) ve yapışkan ray satırın altından başlar.
 * Düzen `row` (dock değil): masaüstünde tam etiketli, yan yana ince düğmeler.
 */
export function OrderQuickRow({
  rootRef,
  actions,
  onAction,
}: {
  rootRef: RefObject<HTMLElement | null>
  actions: readonly OrderQuickAction[]
  onAction: (action: OrderQuickAction, opener: HTMLElement) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const hasActions = actions.length > 0

  useEffect(() => {
    const row = rowRef.current
    const root = rootRef.current
    if (!row || !root || typeof ResizeObserver === "undefined") return
    const write = () => {
      // Tek kolonda gizliyken 0 ölçülür; orada --quick-h kullanılmaz.
      root.style.setProperty("--quick-h", `${Math.ceil(row.getBoundingClientRect().height)}px`)
    }
    write()
    const observer = new ResizeObserver(write)
    observer.observe(row)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--quick-h")
    }
  }, [rootRef, hasActions])

  // İşlem yoksa (kilitli/iptal iş emri) boş yapışkan şerit çizilmez; --quick-h tanımsız kalır.
  if (!hasActions) return null

  return (
    <div ref={rowRef} className={detail.quickRow}>
      <OrderQuickActions actions={actions} onAction={onAction} />
    </div>
  )
}
