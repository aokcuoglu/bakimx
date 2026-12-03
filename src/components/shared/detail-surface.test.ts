import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { DetailEmpty, DetailField, DetailItem, DetailPanel, DetailPanelLink } from "./detail-surface"

/** #1366 — paylaşılan detay yüzeyi. */
const read = (...parts: string[]) => readFileSync(join(import.meta.dir, ...parts), "utf8")
const SOURCE = read("detail-surface.tsx")
const CSS = read("detail-surface.module.css")
/** Yorumlar ayıklanmış CSS (yorumdaki `.sub` adı sayılmasın). */
const CSS_RULES = CSS.replace(/\/\*[\s\S]*?\*\//g, "")
const SURFACE_CSS = read("..", "dashboard", "surface.module.css")
const ORDER_CSS = read("..", "orders", "order-detail.module.css")

/** Bir CSS kuralının gövdesi (seçiciden ilk `}`e). */
const rule = (css: string, selector: string) => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start).toBeGreaterThanOrEqual(0)
  return css.slice(start + 1, css.indexOf("}", start) + 1)
}
const declaration = (css: string, selector: string, property: string) => {
  const body = rule(css, selector)
  const match = body.match(new RegExp(`${property}:\\s*([^;]+);`))
  expect(match).not.toBeNull()
  return match![1].trim()
}

describe("bileşenler", () => {
  test("panel başlığı sayı ve yan içerik taşır; içerik kartta", () => {
    const html = renderToStaticMarkup(
      createElement(DetailPanel, { title: "Araçlar", count: 3, aside: createElement("span", { id: "aside" }) }, "içerik"),
    )
    const labelledBy = html.match(/^<section aria-labelledby="([^"]+)"/)
    expect(labelledBy).not.toBeNull()
    expect(html).toContain(`<h3 id="${labelledBy![1]}"`)
    expect(html).not.toContain("aria-label=")
    expect(html).toMatch(/<h3[^>]*>Araçlar<span[^>]*>3<\/span><\/h3>/)
    expect(html).toContain('<span id="aside"></span>')
    expect(html).toMatch(/<div[^>]*>içerik<\/div><\/section>$/)
  })

  test("gömülü panel başlığı küçük: compactTitle iki sınıflı seçiciyle 22px'i ezer (#1405)", () => {
    // bun test CSS modül sınıflarını boş döndürür; bağlama kaynaktan okunur.
    expect(SOURCE).toContain("cn(surface.panelTitle, compactTitle && styles.panelTitleCompact)")
    expect(declaration(CSS, ".panel .panelTitleCompact", "font-size")).toBe("16px")
  })

  test("sayı yoksa başlıkta boş span yok; bare kart çizmez", () => {
    const html = renderToStaticMarkup(createElement(DetailPanel, { title: "Durum", bare: true }, "içerik"))
    expect(html).toMatch(/<h3[^>]*>Durum<\/h3>/)
    expect(html).toMatch(/<\/div>içerik<\/section>$/)
  })

  test("DetailField etiket + değer; stack uzun metin kuralını kullanır", () => {
    const flat = renderToStaticMarkup(createElement(DetailField, { label: "Tutar" }, "100"))
    expect(flat).toMatch(/^<div[^>]*><div[^>]*>Tutar<\/div><div[^>]*>100<\/div><\/div>$/)
    expect(SOURCE).toContain("cn(styles.kv, stack && styles.kvStack)")
    expect(rule(CSS, ".kvStack .kvValue")).toContain("white-space:pre-wrap")
  })

  test("DetailItem href'le bağlantı ve ok, href'siz düz satır", () => {
    const linked = renderToStaticMarkup(createElement(DetailItem, { href: "/vehicles/1", title: "Araç", sub: "2020" }))
    expect(linked).toMatch(/^<a [^>]*href="\/vehicles\/1"/)
    expect(linked).toContain("<svg")
    const plain = renderToStaticMarkup(createElement(DetailItem, { title: "Kayıt", meta: "01.01.2026" }))
    expect(plain).toMatch(/^<div[ >]/)
    expect(plain).not.toContain("<svg")
  })

  test("DetailEmpty data-slot taşır (iş emri modülündeki komşu ayracı buna bağlı)", () => {
    expect(renderToStaticMarkup(createElement(DetailEmpty, null, "Yok"))).toContain('data-slot="detail-empty"')
    expect(ORDER_CSS).toContain(':global([data-slot="detail-empty"]) + .block')
  })

  test("panel bağlantısı gerçek <a>, -strong ton ve telefonda dokunma katmanı", () => {
    const html = renderToStaticMarkup(createElement(DetailPanelLink, { href: "/x" }, "Ekle"))
    expect(html).toMatch(/^<a [^>]*href="\/x"/)
    expect(declaration(CSS, ".panelLink", "color")).toBe("var(--primary-strong)")
    expect(CSS).toContain(".panelLink::before { content:\"\"; position:absolute;")
  })
})

describe("kaynak sözleşmesi", () => {
  test("sunucu bileşeninden kullanılabilir: use client yok, surface.tsx içeri alınmaz", () => {
    expect(SOURCE).not.toMatch(/^["']use client["']/m)
    expect(SOURCE).not.toContain('@/components/dashboard/surface"')
  })

  test("CSS modülünde String.prototype adları yok (bun testte sınıf adı yerine işlev döner)", () => {
    for (const name of ["sub", "link", "big", "small", "bold", "fixed", "anchor"]) {
      expect(CSS_RULES).not.toMatch(new RegExp(`\\.${name}\\b(?![A-Za-z-])`))
    }
  })

  test(".panel ayraç/hover tonunu surface.root ile aynı değerle tanımlar", () => {
    for (const prop of ["--dash-sep", "--dash-hover"]) {
      const surfaceRoot = SURFACE_CSS.slice(SURFACE_CSS.indexOf("\n.root {"))
      const value = surfaceRoot.match(new RegExp(`${prop}:\\s*([^;]+);`))![1].trim()
      expect(declaration(CSS, ".panel", prop)).toBe(value)
    }
  })

  test("iş emri modülünde kalan satır parçaları paylaşılanla birebir aynı", () => {
    for (const selector of [".itemStart", ".itemMain", ".itemTitle", ".itemSub", ".itemMeta", ".block", ".block + .block"]) {
      expect(rule(ORDER_CSS, selector)).toBe(rule(CSS, selector))
    }
    // Taşınan kurallar iş emri modülünde iki kez tanımlanmaz.
    for (const selector of [".kv", ".kvLabel", ".kvValue", ".item", ".itemEnd", ".emptyText"]) {
      expect(ORDER_CSS).not.toContain(`\n${selector} {`)
    }
  })
})
