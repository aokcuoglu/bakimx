"use client"

import * as React from "react"
import { FocusScope } from "radix-ui/internal"

import { isModalOpen, subscribeModal } from "@/components/ui/modal-presence"
import {
  isToastFocused,
  matchesToastHotkey,
  shouldReturnFocusFromToast,
  TOASTER_SELECTOR,
  toastFocusRestoreTarget,
} from "@/components/ui/toast-layer"

function isInside(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && target.closest(selector) !== null
}

function focusToaster(event: Event) {
  event.preventDefault()
  document.querySelector<HTMLElement>(TOASTER_SELECTOR)?.focus({ preventScroll: true })
}

function keepFocusOnUnmount(event: Event) {
  event.preventDefault()
}

/**
 * Modal açıkken Alt+T ile toast'a klavye erişimi (#1208).
 *
 * Sorun: sonner'ın kısayolu toaster `<ol>`'una odak verir, ama Radix
 * `FocusScope` tuzağı document `focusin`'de odağı anında diyaloğa geri atar.
 * Radix'in kendi mekanizması: modül düzeyindeki yığına yeni bir `FocusScope`
 * eklenince üstteki tuzak DURAKLAR, o kalkınca devam eder. Köprü kısayolda
 * içi boş, tuzaksız bir `FocusScope` bağlar — diyaloğun tuzağı duraklar ve
 * odak toaster'a geçer; odak toaster'dan çıkınca (Tab, Escape, toast
 * kapanınca) köprü kalkar ve tuzak geri gelir. Modal yokken sonner'ın kendi
 * kısayolu zaten çalışır; köprü devreye girmez.
 *
 * `FocusScope` hep bağlı kalır, yalnız `asChild` çocuğu açılır/kapanır: Radix
 * yığına ekleme/çıkarmayı kapsayıcı öğe değişince yapar. Bileşenin kendisini
 * koşullu bağlamak StrictMode'un çift efektinde yığından erken düşmesine yol
 * açardı (temizlikteki `setTimeout` yeniden eklemeden SONRA çalışır).
 */
export function ToastFocusBridge() {
  const [active, setActive] = React.useState(false)
  const returnTarget = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!matchesToastHotkey(event)) return
      if (!isModalOpen()) return
      if (!document.querySelector(TOASTER_SELECTOR)) return
      if (!isToastFocused()) {
        const current = document.activeElement
        returnTarget.current = current instanceof HTMLElement && current !== document.body ? current : null
      }
      setActive(true)
    }
    document.addEventListener("keydown", onKeyDown)
    const unsubscribe = subscribeModal(() => {
      if (!isModalOpen()) setActive(false)
    })
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      unsubscribe()
    }
  }, [])

  React.useEffect(() => {
    if (!active) return

    const restore = () => {
      const target = toastFocusRestoreTarget(returnTarget.current, document)
      returnTarget.current = null
      if (!(target instanceof HTMLElement)) return
      // Yedek hedef modal Content'in kendisi: Radix ona zaten tabindex=-1 verir.
      if (!target.hasAttribute("tabindex") && target.tabIndex < 0) target.tabIndex = -1
      target.focus({ preventScroll: true })
    }
    const deactivate = (restoreFocus: boolean) => {
      setActive(false)
      if (restoreFocus) restore()
    }
    // Odaklı toast DOM'dan kalkınca (süre doldu, kapat düğmesi) odak body'ye
    // düşer; tarayıcı bunun için her zaman `focusout` atmaz. Son toast
    // kalkınca sonner odağı kendisi geri verebilir — o zaman yalnız köprü kalkar.
    let frame = 0
    const checkLost = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (isToastFocused()) return
        const current = document.activeElement
        deactivate(!current || current === document.body)
      })
    }

    function onFocusIn(event: FocusEvent) {
      if (isInside(event.target, TOASTER_SELECTOR)) return
      // Tab ile arka sayfaya ya da (iç içe modalda) dıştaki modala çıkan odak
      // geri alınır — bkz. `shouldReturnFocusFromToast`.
      deactivate(shouldReturnFocusFromToast(event.target, returnTarget.current, document))
    }
    function onFocusOut(event: FocusEvent) {
      if (event.relatedTarget === null && isInside(event.target, TOASTER_SELECTOR)) checkLost()
    }
    function onKeyDown(event: KeyboardEvent) {
      // Diyalog açık kalır: Radix'in Escape'i `yieldEscapeToToastFocus` ile iptal edilir.
      if (event.key === "Escape" && isToastFocused()) deactivate(true)
    }

    const region = document.querySelector(TOASTER_SELECTOR)?.parentElement
    const observer = new MutationObserver(checkLost)
    if (region) observer.observe(region, { childList: true, subtree: true })
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("focusout", onFocusOut)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [active])

  return (
    // Kapalıyken Slot null çocuk için null döner (@radix-ui/react-slot 1.3.3 dist/index.mjs:44-50): kapsayıcı yok, yığına eklenmez.
    <FocusScope.Root asChild onMountAutoFocus={focusToaster} onUnmountAutoFocus={keepFocusOnUnmount}>
      {active ? <span hidden data-slot="toast-focus-bridge" /> : null}
    </FocusScope.Root>
  )
}
