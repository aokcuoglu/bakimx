import { afterEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { MOTION, ROW_REMOVE_MS, rowRemoveDelayMs } from "./motion"

/**
 * #1104 — liste ekleme/silme ve kaydetme geri bildirimleri.
 *
 * Efektler `MOTION`dan gelir; çağrı yeri keyframe/animasyon sınıfı yazmaz.
 * Böylece "hareketi azalt" koruması tek yerde durur.
 */

const SRC = join(import.meta.dir, "..")
const GLOBALS = readFileSync(join(SRC, "app", "globals.css"), "utf8")
const GRID = readFileSync(join(SRC, "components", "orders", "parts-labor-grid.tsx"), "utf8")

describe("MOTION sınıfları", () => {
  test("her efekt hareket azaltma korumasını taşır", () => {
    for (const [name, cls] of Object.entries(MOTION)) {
      const effects = cls.split(/\s+/).filter((c) => /(?:^|:)(?:animate-|transition|duration-|ease-)/.test(c))
      expect(effects.length, name).toBeGreaterThan(0)
      for (const c of effects) expect(c.startsWith("motion-safe:"), `${name}: ${c}`).toBe(true)
    }
  })

  test("kullanılan animasyonların keyframe'i ve @theme girdisi globals.css'te", () => {
    for (const cls of Object.values(MOTION)) {
      for (const [, name] of cls.matchAll(/animate-([\w-]+)/g)) {
        expect(GLOBALS).toContain(`--animate-${name}:`)
        expect(GLOBALS).toContain(`@keyframes ${name} {`)
      }
    }
  })

  test("ROW_REMOVE_MS, --animate-row-remove süresiyle aynı", () => {
    expect(GLOBALS).toContain(`--animate-row-remove: row-remove ${ROW_REMOVE_MS}ms`)
  })
})

describe("rowRemoveDelayMs", () => {
  const original = globalThis.window
  afterEach(() => {
    globalThis.window = original
  })

  function withReducedMotion(reduce: boolean) {
    globalThis.window = { matchMedia: (q: string) => ({ matches: reduce && q.includes("reduce") }) } as unknown as Window &
      typeof globalThis
  }

  test("hareket serbestken animasyon süresi kadar bekler", () => {
    withReducedMotion(false)
    expect(rowRemoveDelayMs()).toBe(ROW_REMOVE_MS)
  })

  test("hareket azaltma tercihinde beklemez", () => {
    withReducedMotion(true)
    expect(rowRemoveDelayMs()).toBe(0)
  })
})

describe("iş emri kalem listesi (parts-labor-grid)", () => {
  test("animasyon sınıfını doğrudan yazmaz, MOTION'dan alır", () => {
    expect(GRID).not.toMatch(/animate-(?:item-done|row-remove|check-pop)/)
    for (const key of ["rowAdded", "rowRemoving", "confirmPop"]) {
      expect(GRID).toContain(`MOTION.${key}`)
    }
  })

  test("silme iyimser: yanıtı okur, hatada satırı geri koyar", () => {
    const body = GRID.slice(GRID.indexOf("function removeRow("), GRID.indexOf("return (", GRID.indexOf("function removeRow(")))
    expect(body).toContain("rowRemoveDelayMs()")
    expect(body).toContain("!res.ok || !data?.success")
    expect(body).toContain("reinsertRow(prev, row, index)")
    // Silme isteği animasyonu beklemez: fetch, zamanlayıcının İÇİNDE değil.
    const timer = body.slice(body.indexOf("setTimeout("), body.indexOf("rowRemoveDelayMs()"))
    expect(timer).not.toContain("fetch(")
  })
})
