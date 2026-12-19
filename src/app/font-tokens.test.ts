import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "bun:test"

// #1529: GetirBakım yazı tipi sistemi (Manrope gövde, Plus Jakarta Sans 800 italik başlık).
const APP = import.meta.dir
const css = readFileSync(join(APP, "globals.css"), "utf8")
const layout = readFileSync(join(APP, "layout.tsx"), "utf8")

test("yazı tipi dosyaları ve OFL lisansları src/app/fonts altında", () => {
  for (const f of [
    "Manrope-Variable.subset.woff2",
    "PlusJakartaSans-Italic-Display.subset.woff2",
    "Manrope-OFL.txt",
    "PlusJakartaSans-OFL.txt",
  ]) {
    expect(existsSync(join(APP, "fonts", f))).toBe(true)
  }
})

test("beş metrik-uyumlu yedek yüz tam size-adjust değerleriyle tanımlı", () => {
  for (const frag of [
    'font-family: "Manrope Fallback"; src: local("Arial"); font-weight: 400 500; size-adjust: 101.6%',
    'font-family: "Manrope Fallback"; src: local("Arial Bold"), local("Arial-BoldMT"); font-weight: 600 800; size-adjust: 100.4%',
    'font-family: "Manrope Fallback Roboto"; src: local("Roboto"); font-weight: 400 800; size-adjust: 103.5%',
    'font-family: "Jakarta Fallback"; src: local("Arial Bold Italic"), local("Arial-BoldItalicMT"); font-weight: 700 800; font-style: italic; size-adjust: 102.3%',
    'font-family: "Jakarta Fallback Roboto"; src: local("Roboto"); font-weight: 700 800; font-style: italic; size-adjust: 106.4%',
  ]) {
    expect(css).toContain(frag)
  }
})

test("--font-sans Manrope ile başlar, --font-display @theme'de tanımlı", () => {
  expect(css).toMatch(/--font-sans:\s*var\(--font-manrope\)/)
  expect(css).toMatch(/@theme inline\s*\{[\s\S]*?--font-display:\s*var\(--font-display-face\)/)
})

test("gövde harf aralığı yok; yalnız başlıklar sıkılaşır", () => {
  const body = css.match(/\n\s*body\s*\{([^}]*)\}/)?.[1] ?? ""
  expect(body).not.toContain("letter-spacing")
  expect(css).toContain(":where(h1, h2, h3, h4)")
})

test("layout: yalnız Manrope preload edilir, Geist Mono korunur", () => {
  expect(layout).toContain("Geist_Mono")
  expect(layout).toContain('variable: "--font-manrope"')
  expect(layout).toContain('variable: "--font-jakarta"')
  expect(layout.match(/preload: false/g)?.length).toBe(1)
  const jakarta = layout.slice(layout.indexOf("const jakarta"), layout.indexOf("const geistMono"))
  expect(jakarta).toContain("preload: false")
})
