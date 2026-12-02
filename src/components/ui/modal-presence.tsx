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
export type ModalCounter = {
  /** Bir modal açıldı; dönen fonksiyon onu kapatır (birden çok çağrı tek sayılır). */
  acquire: () => () => void
  /** Yalnız 0 ↔ 1 geçişlerinde (ilk modal açıldı / son modal kapandı) haber verir. */
  subscribe: (listener: () => void) => () => void
  isOpen: () => boolean
}

export function createModalCounter(): ModalCounter {
  let count = 0
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of listeners) listener()
  }

  return {
    acquire() {
      count += 1
      if (count === 1) emit()
      let released = false
      return () => {
        if (released) return
        released = true
        count -= 1
        if (count === 0) emit()
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    isOpen: () => count > 0,
  }
}

const modalCounter = createModalCounter()

export const acquireModal = modalCounter.acquire
export const subscribeModal = modalCounter.subscribe
export const isModalOpen = modalCounter.isOpen

const serverSnapshot = () => false

/** Ekranda açık bir modal var mı? Sunucuda (ve hidrasyonda) her zaman `false`. */
export function useModalOpen(): boolean {
  return React.useSyncExternalStore(subscribeModal, isModalOpen, serverSnapshot)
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
        release = acquireModal()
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
