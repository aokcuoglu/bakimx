/**
 * Örtülü sayfa yenilemesinin zamanlaması (#1345). Saf: React ve `window` yok.
 *
 * `window.location.reload()` bir beforeunload korumasıyla ("Kal") iptal edilebilir;
 * sayfa yaşar ama tam ekran yükleme örtüsü sonsuza dek kalırdı (#1309 ile aynı sınıf).
 * Burada `holdMs` sonra `reload()` çağrılır; sayfa `stallMs` içinde gitmediyse
 * `onStalled` çalışır ve çağıran örtüyü kaldırır.
 *
 * Bilerek `useStalledRecovery` kullanılmaz: onun kendiliğinden yeniden denemesi,
 * kullanıcının "Kal" dediği yenilemeyi ikinci kez zorlardı.
 */
import { BRANCH_CLOSED_FALLBACK_MS } from "@/lib/branches/branch-closed-boundary-recovery"

export const RELOAD_STALL_MS = BRANCH_CLOSED_FALLBACK_MS

export function scheduleReload(deps: {
  reload: () => void
  onStalled: () => void
  holdMs: number
  stallMs?: number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}): () => void {
  const setTimer = deps.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const clearTimer =
    deps.clearTimer ?? ((handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>))
  const stallMs = deps.stallMs ?? RELOAD_STALL_MS
  const handles: unknown[] = []

  handles.push(
    setTimer(() => {
      deps.reload()
      // Yenileme `stallMs`ten yavaşsa `onStalled` gezinme sürerken de çalışır (örtü erken kalkar); kabul edildi — ikinci reload yok.
      handles.push(setTimer(deps.onStalled, stallMs))
    }, deps.holdMs),
  )

  return () => {
    for (const handle of handles) clearTimer(handle)
  }
}
