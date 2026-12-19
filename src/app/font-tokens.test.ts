import { existsSync, readdirSync, readFileSync } from "node:fs"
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
  expect(css).toMatch(/@theme inline\s*\{[\s\S]*?--font-display:\s*var\(--font-jakarta, "Jakarta Fallback"\)/)
  expect(css).not.toContain("--font-display-face")
})

test("gövde harf aralığı yok; yalnız başlıklar sıkılaşır", () => {
  const body = css.match(/\n\s*body\s*\{([^}]*)\}/)?.[1] ?? ""
  expect(body).not.toContain("letter-spacing")
  expect(css).toContain(":where(h1, h2, h3, h4)")
})

test("layout: yalnız Manrope kökte, Geist Mono korunur; Jakarta kökte yok", () => {
  expect(layout).toContain("Geist_Mono")
  expect(layout).toContain('variable: "--font-manrope"')
  expect(layout).not.toContain("--font-jakarta")
  expect(layout.match(/preload: false/g)).toBeNull()
})

// #1531: Jakarta yalnız ana sayfa kapsamında; preload yalnız `/` yanıtına girer.
test("(site)/display-font.ts Jakarta'yı preload'lu ve sayfa kapsamında kurar", () => {
  const file = join(APP, "(site)", "display-font.ts")
  expect(existsSync(file)).toBe(true)
  const src = readFileSync(file, "utf8")
  expect(src).toContain('variable: "--font-jakarta"')
  expect(src).not.toContain("preload: false")
  expect(readFileSync(join(APP, "(site)", "page.tsx"), "utf8")).toContain("displayFont.variable")
})

test("display-font'u uygulama, auth ve bileşenler içe aktarmaz", () => {
  const offenders: string[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith(".test.ts") && /from\s+["'][^"']*display-font["']/.test(readFileSync(p, "utf8"))) offenders.push(p)
    }
  }
  for (const d of [join(APP, "(app)"), join(APP, "(site)", "(auth)"), join(APP, "..", "components")]) {
    if (existsSync(d)) walk(d)
  }
  expect(offenders).toEqual([])
})
