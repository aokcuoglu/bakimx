"use client"

import { useEffect, useState } from "react"

type Timers = {
  set: (fn: () => void, ms: number) => unknown
  clear: (id: unknown) => void
}

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

/** Değeri `delayMs` sonra bir kez iletir; dönen işlev bekleyen zamanlayıcıyı iptal eder. */
export function scheduleDebounced<T>(
  value: T,
  delayMs: number,
  commit: (value: T) => void,
  timers: Timers = defaultTimers,
): () => void {
  const id = timers.set(() => commit(value), delayMs)
  return () => timers.clear(id)
}

/**
 * Render'da hangi değerin döneceğini ve durumun eşitlenmesi gerekip gerekmediğini söyler.
 * `delayMs <= 0` iken değer eşzamanlı geçer; durum geride kaldıysa eşitlenir.
 */
export function resolveDebounced<T>(
  value: T,
  debounced: T,
  delayMs: number,
): { result: T; resync: boolean } {
  if (delayMs <= 0) return { result: value, resync: !Object.is(debounced, value) }
  return { result: debounced, resync: false }
}

/**
 * Değerin gecikmeli kopyası. `delayMs <= 0` iken değer eşzamanlı geçer: aynı
 * render'da sıfırlanan bir girdi tek ve anlık istek üretir (#1342). Değer
 * ilkel ya da referans olarak kararlı olmalı; aksi halde `Object.is` döngüye girer.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  const { result, resync } = resolveDebounced(value, debounced, delayMs)
  if (resync) setDebounced(value)

  useEffect(() => {
    if (delayMs <= 0) return
    return scheduleDebounced(value, delayMs, setDebounced)
  }, [value, delayMs])

  return result
}
