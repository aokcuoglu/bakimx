/**
 * Kapalı şube sınırının kurtarma zamanlaması (#1304). Saf: React ve `window` yok.
 *
 * `BranchClosedBoundary` kurtarmayı yalnız bir kez deniyordu; gezinme iptal edilirse
 * (ya da kilidi bir `branchFetch` 403'ü zaten tutuyorsa ve `recover()` `false` döndüyse)
 * kullanıcı sonsuza dek dönen bir göstergede kalıyordu. Burada:
 *   1. `BRANCH_CLOSED_FALLBACK_MS` sonra `onStalled` çağrılır (elle çıkış düğmesi),
 *   2. `BRANCH_CLOSED_REARM_MS` sonra tam bir kez daha `recover()` denenir: ilk deneme
 *      `false` döndüyse kilit başkasındaydı, `true` döndüyse sınırın kendi gezinmesi
 *      iptal edilmiş olabilir. Kilidin kendi yeniden kurma zamanlayıcısı aynı süreyle
 *      daha önce kurulduğundan yeniden deneme kilidi serbest bulur. Daha fazla deneme yok.
 */
import { BRANCH_CLOSED_REARM_MS } from "./branch-closed-fetch"

export const BRANCH_CLOSED_FALLBACK_MS = 4_000

export function watchBranchClosedRecovery(deps: {
  recover: () => boolean
  onStalled: () => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}): () => void {
  const setTimer = deps.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const clearTimer =
    deps.clearTimer ?? ((handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>))

  deps.recover()
  const handles: unknown[] = [
    setTimer(deps.onStalled, BRANCH_CLOSED_FALLBACK_MS),
    setTimer(() => {
      deps.recover()
    }, BRANCH_CLOSED_REARM_MS),
  ]

  return () => {
    for (const handle of handles) clearTimer(handle)
  }
}
