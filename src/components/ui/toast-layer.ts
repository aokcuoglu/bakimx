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

/** Görünür ipucunun ve sağ-Sheet yerleşiminin ölçüt sorguları (#1318). */
export const TOAST_HINT_POINTER_QUERY = "(pointer: fine)"
/**
 * Üst-ortadaki toast'ın yanındaki hap `50% + 178 + 8 px`'ten başlar ve ~150px
 * genişliğindedir; 720px'in altında sağ kenardan taşar (#1318 inceleme).
 */
export const TOAST_HINT_MIN_WIDTH_QUERY = "(min-width: 720px)"

export type ToasterPosition = "top-center" | "top-left" | "top-right" | "bottom-left" | "bottom-right"

/**
 * Toast konumu (#1208, #1289, #1318, #1332): <1024px'te modal açıkken üst-orta.
 * ≥1024px'te Sheet'in alt aksiyon çubuğu sağ altı örter, o yüzden köşe Sheet'in
 * kenarına göre seçilir:
 * - yalnız sağ Sheet → sol alt (#1318);
 * - yalnız alt Sheet (tam genişlik, tüm alt bant) → sağ üst;
 * - sağ + alt birlikte → sol üst (sağ kenar ve alt bant dolu, boş köşe bu);
 * - aksi hâlde sağ alt.
 *
 * ≥1024px'te alttan açılan Sheet yüzeyleri (#1332 envanteri): teknisyen iş
 * ekranının Fotoğraf sayfası (`technician-photo-upload`), İç not sayfası
 * (`work-sheets`) ve çerez onay çubuğu (`cookie-consent`, genel sayfalar);
 * hepsi genişliğe bakmaz. Diğer `BottomSheet` kullanıcıları (`FormSurface` +
 * `parts-labor-grid` `addSurface`, `technician-order-detail`) `useIsMobile()`
 * (<1024px) ile seçilir, `FilterSheet` `lg:hidden`dir: ≥1024px'te diyalog/gizli.
 * Yine de kural genel tutulur: pencere yeniden boyutlanınca ya da yeni bir
 * yüzey eklenince çakışma sessizce geri gelmesin.
 */
export function toastPosition(state: {
  modalOpen: boolean
  belowDesktop: boolean
  rightSheetOpen: boolean
  bottomSheetOpen?: boolean
}): ToasterPosition {
  if (state.modalOpen && state.belowDesktop) return "top-center"
  if (state.modalOpen && state.bottomSheetOpen) return state.rightSheetOpen ? "top-left" : "top-right"
  if (state.modalOpen && state.rightSheetOpen) return "bottom-left"
  return "bottom-right"
}

/** sonner'ın varsayılan görünür toast sayısı (`VISIBLE_TOASTS_AMOUNT`); `Toaster` bunu açıkça verir. */
export const TOAST_VISIBLE_DEFAULT = 3

/**
 * Aynı anda görünen toast sayısı (#1454): üst şeritte (<1024px + modal açık)
 * yalnız BİR toast görünür. Yeni toast öncekinin yerine geçer, yığın oluşmaz;
 * böylece `TOAST_TOP_LANE_PX` şeridi hem toplanmış hem genişletilmiş
 * (`data-expanded="true"`) yığında aşılmaz. Diğer durumlar sonner varsayılanı.
 */
export function toastVisibleCount(state: { modalOpen: boolean; belowDesktop: boolean }): number {
  return state.modalOpen && state.belowDesktop ? 1 : TOAST_VISIBLE_DEFAULT
}

/** Duyuru evresi: modal oturumu başına en çok bir kez `announcing` (#1318). */
export type HintPhase = "idle" | "announcing" | "spent"

export function nextHintPhase(
  prev: HintPhase,
  state: { modalOpen: boolean; toastCount: number; finePointer: boolean }
): HintPhase {
  if (!state.modalOpen) return "idle"
  if (prev === "idle") return state.toastCount > 0 && state.finePointer ? "announcing" : "idle"
  if (prev === "announcing" && state.toastCount === 0) return "spent"
  return prev
}

/** Canlı bölgenin metni: yalnız `announcing` evresinde dolu. */
export function toastHotkeyHint(phase: HintPhase): string {
  return phase === "announcing" ? TOAST_HOTKEY_HINT : ""
}

/**
 * Telefonda palet bu şeridin altından başlar (#1318, #1334);
 * `global-search-box.module.css` ile aynı sayı.
 */
export const TOAST_TOP_LANE_PX = 100

/**
 * Üstteki toast'ın telefonda azami yüksekliği (#1334): üst pay 12px + bu değer + 4px
 * nefes = şerit. `globals.css` aynı sayıyı kullanır; başlık 2, açıklama 1 satıra
 * kırpılır (2×20 + 4 gap + 20 + 12 padding + 2 kenarlık = 78 ≤ 84).
 */
export const TOAST_TOP_MAX_HEIGHT_PX = 84

/**
 * Üstteki toast'ın üst payı (#1334). sonner `mobileOffset`i yalnız <600px'te,
 * `offset`i ≥600px'te okur; `sonner.tsx` ikisine de aynı payı verir, yani
 * <1024px'lik tüm bantta pay 12px'tir ve şerit (12 + 84 + 4) tutar.
 */
export const TOAST_TOP_OFFSET_PX = 12

/** sonner kenar boşluğu ve genişliği: `Toaster` aynı değerleri `--width` ve ipucu konumuna verir. */
export const TOAST_EDGE_PX = 24
export const TOAST_WIDTH_PX = 356
const TOAST_HINT_GAP_PX = 8

/** Görünür ipucu hapının ön toast'ın YANINDAKİ konumu. */
export function toastHintAnchor(position: ToasterPosition): { top?: string; bottom?: string; left?: string; right?: string } {
  const edge = `${TOAST_EDGE_PX}px`
  // Üst kenar sonner'a `offset`/`mobileOffset` ile verilen paydır (#1334), 24px değil.
  const top = `calc(${TOAST_TOP_OFFSET_PX}px + env(safe-area-inset-top))`
  if (position === "bottom-left") {
    return { left: `calc(${edge} + ${TOAST_WIDTH_PX}px + ${TOAST_HINT_GAP_PX}px)`, bottom: edge }
  }
  if (position === "top-left") {
    return { left: `calc(${edge} + ${TOAST_WIDTH_PX}px + ${TOAST_HINT_GAP_PX}px)`, top }
  }
  if (position === "top-right") {
    return { right: `calc(${edge} + ${TOAST_WIDTH_PX}px + ${TOAST_HINT_GAP_PX}px)`, top }
  }
  if (position === "top-center") {
    return { left: `calc(50% + ${TOAST_WIDTH_PX / 2}px + ${TOAST_HINT_GAP_PX}px)`, top }
  }
  return { right: `calc(${edge} + ${TOAST_WIDTH_PX}px + ${TOAST_HINT_GAP_PX}px)`, bottom: edge }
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

export const OPEN_MODAL_CONTENT_SELECTOR = MODAL_CONTENT_SELECTOR.split(",")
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

type ToastLike = { id: string | number; title?: unknown }

/**
 * Tekil toast'lar (#1345): kurtarma kilidi yeniden kurulunca bekletilen her çağrı
 * aynı anda reddedilir ve her biri aynı metni basardı. Başlığı `singletonTitles`
 * içinde olan toast'lardan her başlık için EN ESKİSİ kalır, diğerlerinin kimliği
 * döner. sonner `useSonner().toasts` listesini yeniden eskiye tutar (yeni öne eklenir),
 * yani en eski dizinin sonundadır.
 */
export function duplicateToastIds(
  toasts: readonly ToastLike[],
  singletonTitles: readonly unknown[]
): Array<string | number> {
  const kept = new Set<unknown>()
  const duplicates: Array<string | number> = []
  for (let i = toasts.length - 1; i >= 0; i--) {
    const { id, title } = toasts[i]
    if (!singletonTitles.includes(title)) continue
    if (kept.has(title)) duplicates.push(id)
    else kept.add(title)
  }
  return duplicates
}
