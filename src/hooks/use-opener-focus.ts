"use client"

import { useCallback, useRef } from "react"
import { returnFocusTo } from "@/hooks/use-return-focus"
import { OPEN_MODAL_CONTENT_SELECTOR } from "@/components/ui/toast-layer"

type OpenerDocument = {
  activeElement: unknown
  body: unknown
  getElementById: (id: string) => unknown
}
type OpenerElement = {
  readonly isConnected: boolean
  focus: (options?: FocusOptions) => void
  closest?: (selector: string) => { getAttribute: (name: string) => string | null } | null
}

/** Pencere açılırken odağı tutan öğe; menü maddesiyse ayrıca menünün tetikleyici kimliği. */
export type OpenerSnapshot = {
  element: OpenerElement | null
  menuTriggerId: string | null
  /** Pencerenin altındaki açık modal içerikleri, en yakın olan önce; açan öğe kaybolduysa son yedek (#1330). */
  parentModals: readonly OpenerElement[]
}

const EMPTY: OpenerSnapshot = { element: null, menuTriggerId: null, parentModals: [] }

type ModalScope = { querySelectorAll: (selector: string) => ArrayLike<unknown> }

/**
 * `modal`ın altındaki açık modal içerikleri, en yakın olan önce. Yalnız paylaşılan
 * modal içerikleri sayılır (`toast-layer`daki tanım): `role="dialog"` Popover'da da
 * var. Portal içerikleri açılış sırasıyla `body`ye eklenir, yani listede öncekiler
 * alt katmanlardır. Hiçbiri yoksa boş: Radix'in kendi dönüşü sürer.
 */
export function findParentModals(scope: ModalScope, modal: unknown): OpenerElement[] {
  const open = Array.from(scope.querySelectorAll(OPEN_MODAL_CONTENT_SELECTOR))
  const index = open.indexOf(modal)
  if (index <= 0) return []
  return open.slice(0, index).reverse().filter(isOpenerElement)
}

function isOpenerElement(value: unknown): value is OpenerElement {
  return typeof value === "object" && value !== null && "focus" in value && "isConnected" in value
}

/**
 * Pencerenin ilk çiziminde (Radix odağı içeri almadan önce) odağı tutan öğeyi alır.
 * `BODY` hedef olmaz (Safari fare tıklamasında düğmeye odak vermez). Öğe bir
 * menü maddesiyse menü seçimle birlikte DOM'dan kalkar; menünün tetikleyicisinin
 * kimliği (`role="menu"` → `aria-labelledby`) yedek olarak saklanır.
 */
export function captureOpener(doc: OpenerDocument, parentModals: readonly OpenerElement[] = []): OpenerSnapshot {
  const active = doc.activeElement
  if (!isOpenerElement(active) || active === doc.body) return { ...EMPTY, parentModals }
  const menuTriggerId = active.closest?.('[role="menu"]')?.getAttribute("aria-labelledby") ?? null
  return { element: active, menuTriggerId, parentModals }
}

/** Kapanışta odağın döneceği adaylar: önce açan öğe, o kalktıysa menünün tetikleyicisi, sonra çağıranın kalıcı yedeği (mobil sheet'in içindeki açıcı sheet ile birlikte kalkar), en sonda üst modalın içeriği (#1330: gönderimle devre dışı kalan düğme açılışta odağı BODY'ye bırakır). */
export function openerCandidates(
  snapshot: OpenerSnapshot,
  doc: Pick<OpenerDocument, "getElementById">,
  fallback?: () => unknown,
) {
  const trigger = snapshot.menuTriggerId ? doc.getElementById(snapshot.menuTriggerId) : null
  const stable = fallback?.()
  return [
    snapshot.element,
    isOpenerElement(trigger) ? trigger : null,
    isOpenerElement(stable) ? stable : null,
    ...snapshot.parentModals,
  ]
}

/**
 * Radix modal `Content` odağı yalnız kendi `Trigger`ına döndürür; menü maddesinden
 * ya da koddan açılan (kontrollü) pencere kapanınca odak `BODY`ye düşer. Paylaşılan
 * `DialogContent` / `SheetContent` / `AlertDialogContent` bunu çağırır.
 *
 * Yakalama AÇILIŞ anında yapılır: sarmalayıcı bileşen pencere kapalıyken de
 * (Root çocuklarını hep çizer) bağlı olduğundan ilk çizim doğru an değildir.
 * Radix `onOpenAutoFocus`u FocusScope bağlanırken, odağı içeri almadan önce
 * çağırır; o an `activeElement` hâlâ açan öğedir. Kapanışta öğe DOM'daysa
 * odaklanır (Radix ile aynı şekilde `preventScroll`). Çağıranın handler'ları
 * önce çalışır ve `preventDefault` ederse karışılmaz.
 */
export function useOpenerFocus(
  onOpenAutoFocus?: (event: Event) => void,
  onCloseAutoFocus?: (event: Event) => void,
  fallback?: () => unknown,
) {
  const snapshot = useRef<OpenerSnapshot>(EMPTY)

  const handleOpenAutoFocus = useCallback(
    (event: Event) => {
      snapshot.current = captureOpener(document, findParentModals(document, event.target))
      onOpenAutoFocus?.(event)
    },
    [onOpenAutoFocus],
  )

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      const opener = snapshot.current
      snapshot.current = EMPTY
      onCloseAutoFocus?.(event)
      if (event.defaultPrevented) return
      returnFocusTo(event, openerCandidates(opener, document, fallback), { preventScroll: true })
    },
    [onCloseAutoFocus, fallback],
  )

  return { onOpenAutoFocus: handleOpenAutoFocus, onCloseAutoFocus: handleCloseAutoFocus }
}
