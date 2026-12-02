/**
 * `#bölüm` hedefi henüz DOM'da yokken (segment `loading.tsx` önce commit olur)
 * Next kaydırmayı bir kez tüketip kaybeder (#1195). Hedef sonradan gelirse
 * bir kez hizalarız; kullanıcı girdisi ya da zaman aşımı beklemeyi keser.
 */

export const HASH_ALIGN_WINDOW_MS = 6000

const INPUT_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const

export type HashTarget = {
  scrollIntoView: (options: ScrollIntoViewOptions) => void
  /**
   * Yerleşim kutusu var mı? Akışlı (streaming) Suspense içeriği `hidden` bir
   * kapta DOM'a önce gelir: öğe vardır ama `display: none` olduğundan
   * `scrollIntoView` hiçbir şey yapmaz (#1263). Sağlanmazsa çizilmiş sayılır.
   */
  getClientRects?: () => { length: number }
}

/** Hedef çizilmiş mi (yerleşim kutusu var mı)? */
export function isLaidOut(target: HashTarget): boolean {
  return target.getClientRects === undefined || target.getClientRects().length > 0
}

export type HashAlignDeps = {
  getTarget: (id: string) => HashTarget | null
  /** DOM değişimini izler; dönen fonksiyon izlemeyi bırakır. */
  observe: (onMutate: () => void) => () => void
  requestFrame: (cb: () => void) => number
  cancelFrame: (handle: number) => void
  setTimer: (cb: () => void, ms: number) => number
  clearTimer: (handle: number) => void
  /** Kullanıcı girdisi dinleyicisi ekler; dönen fonksiyon kaldırır. */
  onUserInput: (cb: () => void) => () => void
  /**
   * Hash'li kaydırmayı kendisi yöneten hedef mi? Öyleyse dokunmayız (#1207).
   * Sözleşme: hedef öğede `data-section` varsa sayfa kendi kaydırmasını yürütür
   * (ör. sipariş detayı `useOrderSectionScroll`); biz üstüne binmeyiz.
   */
  ownsScroll?: (id: string) => boolean
}

export type NavState = { pathname: string; search: string }
export type NavAction = "none" | "top" | "wait-for-hash" | "align-hash"

/** Popstate anındaki konum; sorgu `useSearchParams().toString()` biçimine normalleştirilir. */
export function popstateLocation(pathname: string, rawSearch: string): NavState {
  return { pathname, search: new URLSearchParams(rawSearch).toString() }
}

/**
 * Popstate bayrağı yalnız, bayrağı koyan adımın vardığı konumu gören ilk
 * çalışmada geçerlidir (#1261). Yol/sorgu değiştirmeyen bir adım (aynı URL'li
 * lightbox/damage-capture girdisini Geri ile kapatmak) efekti hiç çalıştırmaz;
 * bayat bayrak sonraki ileri gezintiye geldiğinde konum farklı olur → geri/ileri
 * sayılmaz. Gerçek geri/ileri'de Next vardığı konumu render eder → eşleşir.
 * Varsayım: `basePath` yok (`usePathname()` onu düşürür, `location.pathname`
 * düşürmez). Eklenirse karşılaştırma sessizce "ileri gezinme"ye kayar.
 */
export function isHistoryTraversal(recorded: NavState | null, current: NavState): boolean {
  return recorded !== null && recorded.pathname === current.pathname && recorded.search === current.search
}

/**
 * Gezinme sonrası ne yapılacağı (saf karar).
 * - geri/ileri: tarayıcı konumu kendisi yönetir → none
 * - yol değişti: hash yoksa üste (top), varsa hedef gelince hizala (wait-for-hash, #1195)
 * - yalnız sorgu değişti: hash varsa VE bir önceki çalışmadaki hash'ten farklıysa
 *   hizala (align-hash, #1207); hash aynıysa dokunma — ek özellik penceresi
 *   `?addon=` sorgusunu düşürünce sayfa bölüm başına geri atlamasın
 */
export function shouldAlignOnNavigation(
  prev: NavState,
  next: NavState,
  traversal: boolean,
  hash: string,
  prevHash: string,
): NavAction {
  if (traversal) return "none"
  if (prev.pathname !== next.pathname) return hash ? "wait-for-hash" : "top"
  if (prev.search !== next.search && hash && hash !== prevHash) return "align-hash"
  return "none"
}

/**
 * Belge ömründe ilk mount'ta, doğrudan `navigate` ile gelinmişse ve konum
 * henüz kaydırılmamışsa (tarayıcı/kullanıcı kaydırdıysa dokunma) hizala.
 */
export function shouldAlignOnFullLoad(input: {
  hash: string
  navigationType: string | undefined
  firstMountOfDocument: boolean
  scrollY: number
  targetPresent: boolean
}): boolean {
  if (!input.hash || !input.firstMountOfDocument) return false
  if (input.navigationType !== undefined && input.navigationType !== "navigate") return false
  if (input.targetPresent && input.scrollY > 0) return false
  return true
}

/** Belge ömründe tam yükleme kararının bir kez verildiği yer (modül düzeyinde tutulur). */
export type DocumentLoadGate = { handled: boolean }
/** Bileşen örneğine ait karar hücresi (`useRef(null)`). */
export type FirstMountCell = { current: boolean | null }

/**
 * Tam yükleme hizalamasını başlatır (#1207). "Belgede ilk mount" kararı hücrede
 * saklanır: Strict Mode'un setup → cleanup → setup yeniden çalıştırması aynı
 * kararı görür, ikinci setup hizalamayı kaybetmez.
 */
export function setupFullLoadAlignment(input: {
  cell: FirstMountCell
  gate: DocumentLoadGate
  hash: string
  navigationType: string | undefined
  scrollY: number
  targetPresent: boolean
  align: () => () => void
}): (() => void) | undefined {
  if (input.cell.current === null) {
    input.cell.current = !input.gate.handled
    input.gate.handled = true
  }
  if (
    !shouldAlignOnFullLoad({
      hash: input.hash,
      navigationType: input.navigationType,
      firstMountOfDocument: input.cell.current,
      scrollY: input.scrollY,
      targetPresent: input.targetPresent,
    })
  )
    return undefined
  return input.align()
}

function browserDeps(): HashAlignDeps {
  return {
    getTarget: (id) => document.getElementById(id),
    observe: (onMutate) => {
      const observer = new MutationObserver(onMutate)
      // `hidden`/stil değişimi de yerleşimi açar (akışlı içerik görünür olunca).
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["hidden", "style", "class"],
      })
      return () => observer.disconnect()
    },
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (handle) => window.cancelAnimationFrame(handle),
    setTimer: (cb, ms) => window.setTimeout(cb, ms),
    clearTimer: (handle) => window.clearTimeout(handle),
    ownsScroll: (id) => document.getElementById(id)?.hasAttribute("data-section") ?? false,
    onUserInput: (cb) => {
      for (const type of INPUT_EVENTS) window.addEventListener(type, cb, { passive: true })
      return () => {
        for (const type of INPUT_EVENTS) window.removeEventListener(type, cb)
      }
    },
  }
}

export type HashAlignOptions = {
  /**
   * Hedef zaten DOM'daysa da bir kez hizala (#1207): tam sayfa yüklemesinde ve
   * aynı yolda sorgu+hash değişiminde hedef vardır ama konum yapışkan barın altında değildir.
   */
  alignIfPresent?: boolean
}

export function alignToHashWhenReady(
  id: string,
  deps: HashAlignDeps = browserDeps(),
  { alignIfPresent = false }: HashAlignOptions = {},
): () => void {
  if (!id || deps.ownsScroll?.(id)) return () => {}
  const present = deps.getTarget(id) !== null
  if (present && !alignIfPresent) return () => {}

  let frame: number | null = null
  let stopped = false
  let disconnect: () => void = () => {}
  let removeInput: () => void = () => {}
  let timer = 0

  const stop = () => {
    if (stopped) return
    stopped = true
    disconnect()
    removeInput()
    deps.clearTimer(timer)
    if (frame !== null) deps.cancelFrame(frame)
  }

  const schedule = () => {
    if (stopped || frame !== null) return
    const present = deps.getTarget(id)
    if (!present) return
    if (deps.ownsScroll?.(id)) {
      stop()
      return
    }
    // Gizli kaptaki hedef kaydırılamaz; kap açılınca (DOM değişimi) yeniden denenir (#1263).
    if (!isLaidOut(present)) return
    // Yerleşim otursun diye bir kare bekle; `html` smooth olabilir → anlık.
    // Düğüm kare içinde değişmiş olabilir (yeniden çizim) → yeniden sorgula.
    frame = deps.requestFrame(() => {
      frame = null
      const target = deps.getTarget(id)
      if (!target) return
      if (deps.ownsScroll?.(id)) {
        stop()
        return
      }
      if (!isLaidOut(target)) return
      target.scrollIntoView({ block: "start", behavior: "instant" })
      stop()
    })
  }

  disconnect = deps.observe(schedule)
  removeInput = deps.onUserInput(stop)
  timer = deps.setTimer(stop, HASH_ALIGN_WINDOW_MS)
  schedule()
  return stop
}
