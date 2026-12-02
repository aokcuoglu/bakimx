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

/**
 * Toast'lara klavyeyle ulaşma kısayolu (#1208): sonner'ın kendi varsayılanı
 * (Alt+T). `Toaster`'a açıkça verilir ki `ToastFocusBridge` aynı tuşu dinlesin.
 */
export const TOAST_HOTKEY = ["altKey", "KeyT"] as const

/**
 * Modal açıkken toast'ın üste taşındığı genişlik (#1289). Alt çubuk
 * (`lg:hidden`) ile aynı kırılım: <1024px'te alt nav + diyalog alt çubuğu
 * aynı bantta durur. sonner'ın kendi 600px kırılımı değildir.
 */
export const TOAST_TOP_WHEN_MODAL_QUERY = "(max-width: 1023px)"

/** Modal açıkken toast varsa ekran okuyucuya duyurulan kısayol ipucu (#1289). */
export const TOAST_HOTKEY_HINT = "Bildirime gitmek için Alt+T'ye, diyaloğa dönmek için Escape'e basın."

/** İpucu yalnız hem modal hem toast varken; aksi hâlde boş (canlı bölge sessiz). */
export function toastHotkeyHint(modalOpen: boolean, toastCount: number): string {
  return modalOpen && toastCount > 0 ? TOAST_HOTKEY_HINT : ""
}

type HotkeyEventLike = Partial<Record<(typeof TOAST_HOTKEY)[number], unknown>> & {
  code?: string
}

/** sonner'ın eşleştirme kuralıyla aynı: her parça ya bir değiştirici bayrağı ya da `event.code`. */
export function matchesToastHotkey(event: HotkeyEventLike): boolean {
  return TOAST_HOTKEY.every((key) => Boolean(event[key]) || event.code === key)
}

type ActiveElementDocument = {
  activeElement: { closest?: (selector: string) => unknown } | null
}

/** Odak şu an toaster'ın (ya da içindeki bir toast'ın) üstünde mi? */
export function isToastFocused(doc: ActiveElementDocument | undefined = globalThis.document): boolean {
  const active = doc?.activeElement
  if (!active || typeof active.closest !== "function") return false
  return active.closest(TOASTER_SELECTOR) != null
}

type EscapeLike = { defaultPrevented: boolean; preventDefault: () => void }

/**
 * Radix overlay'lerinin `onEscapeKeyDown` zincirindeki halka (#1208): odak
 * `ToastFocusBridge` ile toast'tayken basılan Escape diyaloğu kapatmaz —
 * yalnız odağı diyaloğa geri verir (köprü yapar). Radix Escape'i document
 * capture fazında dinlediği için toast'ın içinden basılan tuş da ona ulaşır.
 * Çağıranın handler'ı önce çalışır ve `preventDefault` ederse karışmayız.
 */
export function yieldEscapeToToastFocus<E extends EscapeLike>(
  event: E,
  onEscapeKeyDown?: (event: E) => void,
  doc?: ActiveElementDocument
): void {
  onEscapeKeyDown?.(event)
  if (event.defaultPrevented) return
  if (isToastFocused(doc)) event.preventDefault()
}

/**
 * `<ModalPresence />` taşıyan paylaşılan modal Content'leri. `role="dialog"`
 * değil: Popover içeriği de o rolü taşır ve "en üstteki modal" sanılırdı.
 */
export const MODAL_CONTENT_SELECTOR =
  '[data-slot="dialog-content"],[data-slot="sheet-content"],[data-slot="alert-dialog-content"]'

const OPEN_MODAL_CONTENT_SELECTOR = MODAL_CONTENT_SELECTOR.split(",")
  .map((selector) => `${selector}[data-state="open"]`)
  .join(",")

type ModalLike = { contains(other: unknown): boolean }
type RestoreNode<M> = { readonly isConnected: boolean; closest(selector: string): M | null }
type ModalDocument<M> = { querySelectorAll(selector: string): ArrayLike<M> }

/**
 * En üstteki açık modal: Radix her modalı body'nin sonuna portal'lar, yani
 * iç içe modallarda belge sırasındaki SONUNCU en üsttekidir.
 */
export function topmostOpenModal<M>(doc: ModalDocument<M>): M | null {
  const open = doc.querySelectorAll(OPEN_MODAL_CONTENT_SELECTOR)
  return open.length > 0 ? open[open.length - 1] : null
}

/**
 * Odak toaster'dan çıkınca geri alınacak mı? (#1208) Toaster portal'lardan
 * ÖNCE durduğu için son toast'tan ileri Tab, iç içe modallarda DIŞTAKİ
 * modala düşer — iç modalın tuzağı o an duraklatılmış olduğundan odak
 * arkada kalırdı. Ölçüt: hedef, `returnTarget`ın bulunduğu modalın (o yoksa
 * en üstteki açık modalın) içinde değilse geri al.
 */
export function shouldReturnFocusFromToast<M extends ModalLike>(
  target: unknown,
  returnTarget: RestoreNode<M> | null,
  doc: ModalDocument<M>
): boolean {
  const home = (returnTarget?.isConnected ? returnTarget.closest(MODAL_CONTENT_SELECTOR) : null) ?? topmostOpenModal(doc)
  return home !== null && !home.contains(target)
}

/** Odağın döneceği öğe: bağlıysa `returnTarget`, değilse en üstteki açık modal. */
export function toastFocusRestoreTarget<E extends RestoreNode<unknown>, M>(
  returnTarget: E | null,
  doc: ModalDocument<M>
): E | M | null {
  if (returnTarget?.isConnected) return returnTarget
  return topmostOpenModal(doc)
}

/**
 * Köprü kalkarken Radix `FocusScope` yığından çıkmayı `setTimeout(0)` ile
 * geciktirir (`@radix-ui/react-focus-scope` temizlik efekti): odak toaster'dan
 * diyaloğa dönse bile diyaloğun tuzağı bu kısa pencerede hâlâ DURAKLIDIR —
 * keydown ve focusin işleyicileri `paused` ile erken döner. Pencerede (özellikle
 * Tab'a basılı tutulurken, #1208) son kontrolden ileri Tab odağı diyaloğun
 * dışına, odak korumasına (`span`) ve arka sayfaya bırakıyordu.
 *
 * Bu küçük durum makinesi pencereyi işaretler: `begin()` köprü kalkarken,
 * `end()` Radix yığından çıkmadan hemen önce `onUnmountAutoFocus` atınca ya da
 * yeni bir köprü bağlanınca çağrılır. Pencere açıkken diyaloğun dışına düşen
 * odak en üstteki modala geri alınır.
 */
export function createScopeHandoff() {
  let pending = false
  return {
    begin() {
      pending = true
    },
    end() {
      pending = false
    },
    isPending: () => pending,
    shouldReclaim<M extends ModalLike>(target: unknown, doc: ModalDocument<M>): boolean {
      return pending && shouldReturnFocusFromToast(target, null, doc)
    },
  }
}
