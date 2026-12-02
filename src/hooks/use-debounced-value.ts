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
 * Değerin gecikmeli kopyası. `delayMs <= 0` iken değer eşzamanlı geçer: aynı
 * render'da sıfırlanan bir girdi tek ve anlık istek üretir (#1342).
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  if (delayMs <= 0 && !Object.is(debounced, value)) setDebounced(value)

  useEffect(() => {
    if (delayMs <= 0) return
    return scheduleDebounced(value, delayMs, setDebounced)
  }, [value, delayMs])

  return delayMs <= 0 ? value : debounced
}
