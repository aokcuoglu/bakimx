import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1103 — ortak bileşenlerin hareket dili.
 *
 * Alt sayfa kenardan TAM kayarak gelir (iOS eğrisi, açılış 300 ms / kapanış
 * 200 ms), diyalog 200 / 150 ms, sekme paneli ve `keepMounted` açılır bölüm
 * kısa bir belirmeyle açılır. Hareket azaltma tercihinde hepsi kapanır.
 *
 * Bu kapı kaynak tarar; tarayıcıda ölçülen davranışı değil, onu üreten
 * sınıfları bekçiler:
 * - eğri token'ları (`--ease-enter` / `--ease-exit`) `globals.css`'te durur,
 * - alt sayfa 40 px'lik `slide-*-10` kaymasına geri dönmez,
 * - animasyon yazan her sınıf dizgesi kendi `motion-reduce:` korumasını taşır,
 * - `globals.css`'teki güvenlik ağı (bileşen başına korunmamış popover, menü,
 *   ipucu yüzeyleri için) silinmez.
 */

const UI_DIR = import.meta.dir
const GLOBALS = readFileSync(join(UI_DIR, "..", "..", "app", "globals.css"), "utf8")
const read = (file: string) => readFileSync(join(UI_DIR, file), "utf8")

/** Dosyadaki çift tırnaklı dizgeler (sınıf listeleri bu biçimde yazılır). */
function stringLiterals(source: string): string[] {
  return [...source.matchAll(/"([^"\n]*)"/g)].map((m) => m[1])
}

const ANIMATING = /(?:^|\s)(?:[\w:[\]=-]+:)?animate-(?:in|out)(?=\s|$)/

describe("#1103 hareket token'ları", () => {
  test("eğriler @theme içinde tanımlı (ease-enter / ease-exit üretir)", () => {
    expect(GLOBALS).toMatch(/--ease-enter:\s*cubic-bezier\(0\.32, 0\.72, 0, 1\);/)
    expect(GLOBALS).toMatch(/--ease-exit:\s*cubic-bezier\([^)]+\);/)
  })

  test("hareket azaltma güvenlik ağı yerinde", () => {
    const reduceBlocks = [...GLOBALS.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map(
      (m) => m[1]
    )
    const net = reduceBlocks.find((block) => block.includes('[class*="animate-in"]'))
    expect(net).toBeDefined()
    for (const selector of [
      '[class*="animate-in"]',
      '[class*="animate-out"]',
      '[class*="animate-collapsible-"]',
      '[class*="animate-accordion-"]',
    ]) {
      expect(net).toContain(selector)
    }
    expect(net).toContain("animation: none !important;")
  })
})

describe("#1103 alt sayfa (Sheet)", () => {
  const sheet = read("sheet.tsx")
  const content = stringLiterals(sheet).find((s) => s.includes("fixed z-50 flex flex-col"))

  test("içerik sınıfı bulunur", () => {
    expect(content).toBeDefined()
  })

  test("dört kenarda da tam kayma — 40 px'lik `-10` kaymasına dönüş yok", () => {
    for (const side of ["bottom", "left", "right", "top"]) {
      expect(content).toContain(`data-[side=${side}]:data-[state=open]:slide-in-from-${side} `)
      expect(content).toMatch(new RegExp(`data-\\[side=${side}\\]:data-\\[state=closed\\]:slide-out-to-${side}(?=\\s|$)`))
    }
    expect(content).not.toMatch(/slide-(?:in-from|out-to)-(?:bottom|left|right|top)-\d/)
  })

  test("açılış 300 ms iOS eğrisi, kapanış 200 ms hızlanan eğri", () => {
    for (const cls of [
      "data-[state=open]:duration-300",
      "data-[state=open]:ease-enter",
      "data-[state=closed]:duration-200",
      "data-[state=closed]:ease-exit",
    ]) {
      expect(content).toContain(cls)
    }
  })
})

describe("#1103 hareket azaltma koruması bileşende", () => {
  for (const file of ["sheet.tsx", "dialog.tsx", "alert-dialog.tsx", "collapsible.tsx", "tabs.tsx"]) {
    test(`${file}: animasyon yazan her dizge motion-reduce: korumasını taşır`, () => {
      const animated = stringLiterals(read(file)).filter((s) => ANIMATING.test(s))
      expect(animated.length).toBeGreaterThan(0)
      for (const literal of animated) {
        expect(literal).toMatch(/motion-reduce:(?:data-\[state=(?:open|closed)\]:)?animate-none/)
      }
    })
  }

  test("dialog / alert-dialog: açılış 200 ms, kapanış 150 ms", () => {
    for (const file of ["dialog.tsx", "alert-dialog.tsx"]) {
      const source = read(file)
      expect(source).toContain("data-[state=open]:duration-200 data-[state=open]:ease-enter")
      expect(source).toContain("data-[state=closed]:duration-150 data-[state=closed]:ease-exit")
    }
  })

  test("keepMounted Collapsible açılırken belirir, kapanış anında", () => {
    const keep = stringLiterals(read("collapsible.tsx")).find((s) => s.includes("data-[state=closed]:hidden"))
    expect(keep).toContain("data-[state=open]:animate-in")
    expect(keep).toContain("data-[state=open]:fade-in-0")
    expect(keep).not.toContain("animate-out")
  })
})
