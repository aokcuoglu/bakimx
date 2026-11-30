/**
 * Toast'lar (sonner) Radix `Dialog`/`Sheet` portal'ının DIŞINDA, body'nin
 * doğrudan çocuğu olarak durur. Radix `DismissableLayer` bu yüzden toast'a
 * dokunmayı "dış etkileşim" sayıp açık Dialog/Sheet'i kapatıyordu. Karar (#1195):
 * toast'a dokunmak overlay'i açık tutar.
 */
export const TOASTER_SELECTOR = "[data-sonner-toaster]"

type InteractOutsideLike = {
  defaultPrevented: boolean
  target: unknown
  preventDefault: () => void
}

function isInsideToaster(target: unknown): boolean {
  if (target === null || typeof target !== "object") return false
  const closest = (target as { closest?: unknown }).closest
  if (typeof closest !== "function") return false
  return (target as Element).closest(TOASTER_SELECTOR) !== null
}

/**
 * `DialogContent` / `SheetContent` `onInteractOutside`'ı: çağıranın handler'ı
 * önce çalışır ve `preventDefault` ederse karışmayız; hedef toaster içindeyse
 * kapanmayı iptal ederiz.
 */
export function keepOpenOnToastInteraction<E extends InteractOutsideLike>(
  event: E,
  onInteractOutside?: (event: E) => void
): void {
  onInteractOutside?.(event)
  if (event.defaultPrevented) return
  if (isInsideToaster(event.target)) event.preventDefault()
}
