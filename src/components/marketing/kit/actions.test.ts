import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PillButton } from "./pill-button"
import { RoundIconButton } from "./round-icon-button"
import { TextLink } from "./text-link"
import { Wordmark } from "./wordmark"

const render = (element: ReactElement) => renderToStaticMarkup(element)

test("PillButton href ile tek bir bağlantı üretir, iç içe düğme yok", () => {
  const html = render(createElement(PillButton, { href: "/register" }, "Ücretsiz deneyin"))
  expect(html).toContain('href="/register"')
  expect(html).not.toContain("<button")
  expect(html).toContain("Ücretsiz deneyin")
})

test("PillButton href olmadan gerçek bir düğmedir", () => {
  const html = render(createElement(PillButton, { type: "submit", size: "lg" }, "Beni arayın"))
  expect(html).toContain("<button")
  expect(html).toContain('type="submit"')
})

test("TextLink sona › ekler", () => {
  expect(render(createElement(TextLink, { href: "/demo" }, "Sizi arayalım"))).toContain("Sizi arayalım ›")
})

test("RoundIconButton erişilebilir ad taşır", () => {
  expect(render(createElement(RoundIconButton, { label: "Önceki kart" }, "‹"))).toContain('aria-label="Önceki kart"')
})

test("Wordmark başa dönüş etiketi ve X logosu", () => {
  const html = render(createElement(Wordmark, { variant: "header", href: "#hero" }))
  expect(html).toContain('aria-label="BakımX, başa dön"')
  expect(html).toContain("bakimx-x.svg")
  expect(html).toContain("Bakım")
})

test("hap düğme ölçüleri: telefon rahat, masaüstü (≥768px) sıkı (#1531)", () => {
  const css = readFileSync(new URL("./kit.module.css", import.meta.url), "utf8")
  const rule = (src: string, name: string) => src.match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`))?.[1] ?? ""
  const height = (src: string, name: string) => Number(rule(src, name).match(/height:\s*(\d+)px/)?.[1])
  const fontSize = (src: string, name: string) => Number(rule(src, name).match(/font-size:\s*(\d+)px/)?.[1])
  const desktop = css.match(/@media \(min-width: 768px\) \{\s*\.pillMd[\s\S]*?\n\}\n/)?.[0] ?? ""
  expect(desktop).not.toBe("")
  // telefon
  expect([height(css, "pillHero"), height(css, "pillLg"), height(css, "pillMd"), height(css, "pillNav")]).toEqual([48, 48, 44, 44])
  // masaüstü
  expect([height(desktop, "pillHero") || height(css, "pillHero"), height(desktop, "pillLg"), height(desktop, "pillMd"), height(css, "pillNav")]).toEqual([48, 44, 40, 44])
  expect(rule(css, "pill")).toMatch(/border-radius:\s*12px/)
  for (const name of ["pillMd", "pillLg", "pillHero", "pillNav"]) {
    expect(fontSize(css, name)).toBeGreaterThanOrEqual(14)
    const d = fontSize(desktop, name)
    if (d) expect(d).toBeGreaterThanOrEqual(14)
  }
  // nav hapı her genişlikte 44px: ek dokunma alanı katmanı gerekmez
  expect(desktop).not.toContain(".pillNav")
})

test("PillButton hero boyutu ve degrade tonu işlenir", () => {
  // bun CSS modülü sınıf adı üretmez: eşlemeyi kaynaktan doğrula, render'ı çökmeden dene.
  const src = readFileSync(new URL("./pill-button.tsx", import.meta.url), "utf8")
  expect(src).toContain("hero: styles.pillHero")
  expect(src).toContain("styles.pillOnGradient")
  const html = render(createElement(PillButton, { href: "/register", size: "hero", tone: "on-gradient" }, "Dene"))
  expect(html).toContain('href="/register"')
})

test("degrade üstü odak halkası beyaz outline ve landing'in `.page a:focus-visible` kuralını yener (#1531)", () => {
  const css = readFileSync(new URL("./kit.module.css", import.meta.url), "utf8")
  for (const name of ["pillOnGradient", "textLinkOnGradient"]) {
    const rule = css.match(new RegExp(`\\.${name}\\.${name}:focus-visible\\s*\\{([^}]*)\\}`))?.[1] ?? ""
    expect(rule).toMatch(/outline:\s*2px solid var\(--mk-surface\)/)
    expect(rule).not.toMatch(/--mk-focus-ring/)
  }
})
