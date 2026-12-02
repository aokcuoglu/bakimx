import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { resolveDebounced, scheduleDebounced } from "./use-debounced-value"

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

describe("resolveDebounced (#1342)", () => {
  test("abc -> '' -> x: sıfır gecikmede değer anında geçer ve durum eşitlenir", () => {
    expect(resolveDebounced("abc", "abc", 250)).toEqual({ result: "abc", resync: false })
    // temizlenince gecikme 0'a düşer: bayat "abc" dönmemeli
    expect(resolveDebounced("", "abc", 0)).toEqual({ result: "", resync: true })
    // durum eşitlendi, yeniden yazınca gecikmeli değer bekler
    expect(resolveDebounced("x", "", 250)).toEqual({ result: "", resync: false })
  })

  test("gecikme 250 -> 0 -> 250", () => {
    expect(resolveDebounced("a", "", 250)).toEqual({ result: "", resync: false })
    expect(resolveDebounced("a", "", 0)).toEqual({ result: "a", resync: true })
    expect(resolveDebounced("a", "a", 0)).toEqual({ result: "a", resync: false })
    expect(resolveDebounced("ab", "a", 250)).toEqual({ result: "a", resync: false })
  })
})

describe("kaynak sözleşmesi", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8")
  const PICKERS = [
    "src/components/vehicles/vehicle-brand-model-picker.tsx",
    "src/components/catalog/vehicle-type-selector.tsx",
  ]

  test("kanca gecikme <= 0 iken değeri eşzamanlı döndürür", () => {
    expect(read("src/hooks/use-debounced-value.ts")).toContain("resolveDebounced(value, debounced, delayMs)")
  })

  test("iki seçici de ortak kancayı kullanır, elle clearTimeout yok", () => {
    for (const p of PICKERS) {
      const src = read(p)
      expect(src).toContain("useDebouncedValue(")
      expect(src).not.toContain("clearTimeout(")
      expect(src).toMatch(/import \{ MODEL_SEARCH_DEBOUNCE_MS[^}]*\} from "@\/lib\/catalog\/model-search"/)
    }
  })

  test("kalan satır içi debounce'lar ortak kancaya geçti (#1362)", () => {
    const MIGRATED: { path: string; constant: string; fetches: boolean; guard: string }[] = [
      { path: "src/components/settings/add-local-member-form.tsx", constant: "AVAILABILITY_DEBOUNCE_MS = 400", fetches: false, guard: "debouncedUsername !== normalized" },
      { path: "src/components/parts/part-add-form.tsx", constant: "CODE_LOOKUP_DEBOUNCE_MS = 300", fetches: true, guard: "debouncedKey !== currentKey" },
      { path: "src/components/parts/tecdoc-part-picker.tsx", constant: "SEARCH_DEBOUNCE_MS = 300", fetches: true, guard: "debouncedQuery !== trimmedQuery" },
      { path: "src/components/intake/inline-create-modal.tsx", constant: "EXISTING_PLATE_DEBOUNCE_MS = 400", fetches: true, guard: "debouncedPlate !== lookupPlate" },
    ]
    for (const { path, constant, fetches, guard } of MIGRATED) {
      const src = read(path)
      expect(src).toContain("useDebouncedValue(")
      expect(src).not.toContain("clearTimeout(")
      expect(src).toContain(constant)
      expect(src).toContain(guard)
      if (fetches) expect(src).toContain("signal: controller.signal")
    }
    expect(read("src/components/settings/add-local-member-form.tsx")).toContain("cancelled")
    expect(read("src/components/parts/part-add-form.tsx")).toContain("[currentKey, debouncedKey, lookupEligible, tecdocTypeId]")
  })
})
