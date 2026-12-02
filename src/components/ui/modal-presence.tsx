"use client"

import * as React from "react"

/**
 * Açık modal (Radix `Dialog` / `Sheet` / `AlertDialog`) sayacı (#1208).
 *
 * Toast katmanı modal açıkken iki şeyi farklı yapar: <1024px'te üste taşınır
 * (diyalog/sheet alt çubuğunu örtmesin) ve `ToastFocusBridge` Alt+T'yi diyaloğun
 * odak tuzağını duraklatarak toast'a taşır. İkisi de "şu an açık modal var mı"
 * bilgisine ihtiyaç duyar; bu bilgi paylaşılan sarmalayıcılardaki
 * `<ModalPresence />`'tan gelir, çağrı yerlerinden değil.
 */
export type ModalSide = "top" | "right" | "bottom" | "left"

export type ModalCounter = {
  /**
   * Bir modal açıldı; dönen fonksiyon onu kapatır (birden çok çağrı tek sayılır).
   * `side` verilirse (Sheet) o kenarın sayacı da tutulur (#1318).
   */
  acquire: (side?: ModalSide | null) => () => void
  /** Yalnız 0 ↔ 1 geçişlerinde (toplam ya da bir kenar için) haber verir. */
  subscribe: (listener: () => void) => () => void
  isOpen: () => boolean
  /** O kenardan açılmış herhangi bir Sheet açık mı? */
  hasOpenSide: (side: ModalSide) => boolean
}

export function createModalCounter(): ModalCounter {
  let count = 0
  const sides = new Map<ModalSide, number>()
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of listeners) listener()
  }

  return {
    acquire(side) {
      count += 1
      let changed = count === 1
      if (side) {
        const next = (sides.get(side) ?? 0) + 1
        sides.set(side, next)
        if (next === 1) changed = true
      }
      if (changed) emit()
      let released = false
      return () => {
        if (released) return
        released = true
        count -= 1
        let changedOnRelease = count === 0
        if (side) {
          const next = (sides.get(side) ?? 1) - 1
          sides.set(side, next)
          if (next === 0) changedOnRelease = true
        }
        if (changedOnRelease) emit()
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    isOpen: () => count > 0,
    hasOpenSide: (side) => (sides.get(side) ?? 0) > 0,
  }
}

const modalCounter = createModalCounter()

export const acquireModal = modalCounter.acquire
export const subscribeModal = modalCounter.subscribe
export const isModalOpen = modalCounter.isOpen
export const isModalSideOpen = modalCounter.hasOpenSide

const serverSnapshot = () => false

/** Ekranda açık bir modal var mı? Sunucuda (ve hidrasyonda) her zaman `false`. */
export function useModalOpen(): boolean {
  return React.useSyncExternalStore(subscribeModal, isModalOpen, serverSnapshot)
}

/** Verilen kenardan açılmış bir Sheet açık mı? Sunucuda (ve hidrasyonda) `false`. */
export function useModalSideOpen(side: ModalSide): boolean {
  return React.useSyncExternalStore(subscribeModal, () => isModalSideOpen(side), serverSnapshot)
}

/**
 * Radix `*Primitive.Content`'in İLK çocuğu olarak çizilir. Bağlanmayı değil
 * Content'in `data-state`ini izler: Radix `Presence` içeriği kapanış
 * animasyonu boyunca DOM'da tutar; bağlanmaya bakılsaydı kapanış sırasında
 * atılan toast üstte doğup animasyon bitince alta zıplardı.
 */
export function ModalPresence() {
  const ref = React.useRef<HTMLSpanElement>(null)

  React.useEffect(() => {
    const content = ref.current?.parentElement?.closest("[data-state]")
    if (!content) return

    let release: (() => void) | null = null
    const sync = () => {
      const open = content.getAttribute("data-state") === "open"
      if (open && !release) {
        release = acquireModal(content.getAttribute("data-side") as ModalSide | null)
      } else if (!open && release) {
        release()
        release = null
      }
    }

    sync()
    const observer = new MutationObserver(sync)
    observer.observe(content, { attributes: true, attributeFilter: ["data-state"] })
    return () => {
      observer.disconnect()
      release?.()
      release = null
    }
  }, [])

  return <span hidden data-slot="modal-presence" ref={ref} />
}
