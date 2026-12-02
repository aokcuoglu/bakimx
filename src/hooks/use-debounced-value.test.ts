import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { scheduleDebounced } from "./use-debounced-value"

function fakeTimers() {
  let next = 1
  const pending = new Map<number, () => void>()
  return {
    timers: {
      set: (fn: () => void) => {
        pending.set(next, fn)
        return next++
      },
      clear: (id: unknown) => void pending.delete(id as number),
    },
    flush: () => {
      const fns = [...pending.values()]
      pending.clear()
      fns.forEach((fn) => fn())
    },
  }
}

describe("scheduleDebounced (#1342)", () => {
  test("gecikmeden sonra bir kez iletir", () => {
    const { timers, flush } = fakeTimers()
    const seen: string[] = []
    scheduleDebounced("a", 250, (v) => seen.push(v), timers)
    expect(seen).toEqual([])
    flush()
    expect(seen).toEqual(["a"])
  })

  test("temizlik tetiklenmeden önce çağrılırsa iletmez", () => {
    const { timers, flush } = fakeTimers()
    const seen: string[] = []
    scheduleDebounced("a", 250, (v) => seen.push(v), timers)()
    flush()
    expect(seen).toEqual([])
  })

  test("yeniden zamanlamada yalnız son değer iletilir", () => {
    const { timers, flush } = fakeTimers()
    const seen: string[] = []
    const cancel = scheduleDebounced("a", 250, (v) => seen.push(v), timers)
    cancel()
    scheduleDebounced("ab", 250, (v) => seen.push(v), timers)
    flush()
    expect(seen).toEqual(["ab"])
  })
})

describe("kaynak sözleşmesi", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
  const PICKERS = [
    "src/components/vehicles/vehicle-brand-model-picker.tsx",
    "src/components/catalog/vehicle-type-selector.tsx",
  ]

  test("kanca gecikme <= 0 iken değeri eşzamanlı döndürür", () => {
    expect(read("src/hooks/use-debounced-value.ts")).toContain("return delayMs <= 0 ? value : debounced")
  })

  test("iki seçici de ortak kancayı kullanır, elle clearTimeout yok", () => {
    for (const p of PICKERS) {
      const src = read(p)
      expect(src).toContain("useDebouncedValue(")
      expect(src).not.toContain("clearTimeout(")
      expect(src).toMatch(/import \{ MODEL_SEARCH_DEBOUNCE_MS \} from "@\/lib\/catalog\/model-search"/)
    }
  })
})
