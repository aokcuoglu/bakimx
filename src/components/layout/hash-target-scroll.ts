/**
 * `#bölüm` hedefi henüz DOM'da yokken (segment `loading.tsx` önce commit olur)
 * Next kaydırmayı bir kez tüketip kaybeder (#1195). Hedef sonradan gelirse
 * bir kez hizalarız; kullanıcı girdisi ya da zaman aşımı beklemeyi keser.
 */

export const HASH_ALIGN_WINDOW_MS = 6000

const INPUT_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const

export type HashAlignDeps = {
  getTarget: (id: string) => { scrollIntoView: (options: ScrollIntoViewOptions) => void } | null
  /** DOM değişimini izler; dönen fonksiyon izlemeyi bırakır. */
  observe: (onMutate: () => void) => () => void
  requestFrame: (cb: () => void) => number
  cancelFrame: (handle: number) => void
  setTimer: (cb: () => void, ms: number) => number
  clearTimer: (handle: number) => void
  /** Kullanıcı girdisi dinleyicisi ekler; dönen fonksiyon kaldırır. */
  onUserInput: (cb: () => void) => () => void
}

function browserDeps(): HashAlignDeps {
  return {
    getTarget: (id) => document.getElementById(id),
    observe: (onMutate) => {
      const observer = new MutationObserver(onMutate)
      observer.observe(document.body, { childList: true, subtree: true })
      return () => observer.disconnect()
    },
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (handle) => window.cancelAnimationFrame(handle),
    setTimer: (cb, ms) => window.setTimeout(cb, ms),
    clearTimer: (handle) => window.clearTimeout(handle),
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
  if (!id) return () => {}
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
    if (!deps.getTarget(id)) return
    // Yerleşim otursun diye bir kare bekle; `html` smooth olabilir → anlık.
    // Düğüm kare içinde değişmiş olabilir (yeniden çizim) → yeniden sorgula.
    frame = deps.requestFrame(() => {
      frame = null
      const target = deps.getTarget(id)
      if (!target) return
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
