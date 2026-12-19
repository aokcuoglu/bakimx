import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { AppMockup } from "./app-mockup"
import { CallbackDialogProvider } from "./callback-dialog"
import { DayStrip } from "./day-strip"
import { Faq } from "./faq"
import { Features } from "./features"
import { FinalCta } from "./final-cta"
import { Hero } from "./hero"
import { LandingFooter } from "./landing-footer"
import { LandingHeader } from "./landing-header"
import { Move } from "./move"
import { Price } from "./price"
import { getPublicAddonOffers } from "@/lib/plans-catalog"

const render = (...children: ReactNode[]) =>
  renderToStaticMarkup(createElement(CallbackDialogProvider, null, ...children))

test("hero başlığı sunucu HTML'inde görünür ve gizli başlamaz", () => {
  const html = render(createElement(Hero))
  const h1 = html.match(/<h1[\s\S]*?<\/h1>/)?.[0] ?? ""
  expect(h1).toContain("Oto servisinizi")
  expect(h1).toContain("telefonunuzdan yönetin.")
  expect(html).not.toMatch(/opacity:\s*0/)
  expect(html).not.toContain('data-reveal="pending"')
  expect(html).toMatch(/fetchpriority="high"/i)
})

test("hero Jakarta 800 italik başlık ve kobalt degrade taşır; fiyat başlığı taşımaz (#1531)", () => {
  const hero = render(createElement(Hero))
  const h1Class = hero.match(/<h1[^>]*class="([^"]*)"/)?.[1] ?? ""
  for (const token of ["font-display", "font-extrabold", "italic"]) expect(h1Class).toContain(token)
  expect(hero.match(/<section[^>]*class="([^"]*)"/)?.[1]).toContain("hero-gradient")
  const priceHeading = render(createElement(Price)).match(/<h2[^>]*id="fiyat-t"[^>]*>/)?.[0] ?? ""
  expect(priceHeading).not.toContain("font-display")
})

test("çapalar, CTA hedefleri ve yasal bağlantılar", () => {
  const html = render(createElement(LandingHeader), createElement(Price), createElement(LandingFooter))
  for (const href of ['href="#nasil"', 'href="#ozellikler"', 'href="#fiyat"', 'href="#sorular"', 'href="/login"', 'href="/register"', 'href="/kvkk"', 'href="/privacy"', 'href="/terms"']) {
    expect(html).toContain(href)
  }
  expect(html).toContain("₺1.499")
})

test("ana sayfa dışında üst bant ana sayfanın bölümlerine ve başına bağlanır (#798)", () => {
  // Bant (site) layout'unda her public sayfada durur; "#nasil" orada hiçbir yere gitmez.
  const html = render(createElement(LandingHeader, { anchorBase: "/" }))
  for (const href of ['href="/#nasil"', 'href="/#ozellikler"', 'href="/#fiyat"', 'href="/#sorular"', 'href="/login"', 'href="/register"']) {
    expect(html).toContain(href)
  }
  expect(html).not.toMatch(/href="#/)
  expect(html).toMatch(/<a[^>]*href="\/"[^>]*aria-label="BakımX ana sayfa"|<a[^>]*aria-label="BakımX ana sayfa"[^>]*href="\/"/)
})

test("ana sayfada üst bant sayfa içi çapalara kayar", () => {
  const html = render(createElement(LandingHeader))
  expect(html).toContain('href="#hero"')
  expect(html).not.toContain('href="/#')
})

test("bölüm kimlikleri e-santral çapalarıyla aynı", () => {
  const html = render(createElement(Hero), createElement(DayStrip), createElement(Features), createElement(Move), createElement(Price), createElement(Faq), createElement(FinalCta))
  for (const id of ["hero", "nasil", "ozellikler", "gecis", "fiyat", "sorular"]) expect(html).toContain(`id="${id}"`)
  expect(html.match(/<h1/g)).toHaveLength(1)
})

test("son çağrı WhatsApp'ı yeni sekmede açar", () => {
  const html = render(createElement(FinalCta))
  expect(html).toMatch(/href="https:\/\/wa\.me\/\d+\?text=[^"]+"[^>]*target="_blank"|target="_blank"[^>]*href="https:\/\/wa\.me\//)
})

test("maket ekran okuyucuya tek görsel olarak sunulur", () => {
  const html = renderToStaticMarkup(createElement(AppMockup))
  expect(html).toContain('role="img"')
  expect(html).toContain('aria-hidden="true"')
  expect(html).toContain("Yıldız Oto Servis")
})

test("sayfa sıfırlamaları sıfır özgüllükte; kit sınıflarının margin/rengini ezmez", () => {
  // Görsel QA (22-11): `.page :where(p)` (0,1,0) `.priceSub`/`.tileTitle` margin'lerini ve
  // `.textLink` rengini dosya sırasına göre eziyordu — fiyat kutusu ve özellik kutuları çöktü.
  const css = readFileSync(join(import.meta.dir, "landing.module.css"), "utf8")
  expect(css).not.toMatch(/^\.page :where\(/m)
  expect(css).toContain(":where(.page) :where(h1, h2, h3, p)")
})

test("alt bant çerez tercihlerini yeniden açma düğmesini taşır", () => {
  // Eski ana sayfa footer'ında vardı; kaldırılırsa ziyaretçi çerez onayını geri alamaz (KVKK).
  const html = render(createElement(LandingFooter))
  expect(html).toContain("Çerez tercihleri")
})

test("hero başlığının metni satırlar arasında boşluk taşır (#780)", () => {
  // <br> görünümde satır kırar ama metin düğümüne boşluk koymaz; tarayıcı dışı
  // okuyucular (arama motoru, paylaşım önizlemesi) "servisinizitelefonunuzdan" görür.
  const html = render(createElement(Hero))
  const text = (html.match(/<h1[\s\S]*?<\/h1>/)?.[0] ?? "").replace(/<[^>]+>/g, "")
  expect(text).toBe("Oto servisinizi telefonunuzdan yönetin.")
})

test("üst ve alt bant ana sayfa dışında çapaları köke bağlar (#796)", () => {
  const html = renderToStaticMarkup(createElement(LandingHeader, { anchorBase: "/" })) + renderToStaticMarkup(createElement(LandingFooter, { anchorBase: "/" }))
  expect(html).toContain('href="/#fiyat"')
  expect(html).not.toContain('href="#fiyat"')
  expect(html).not.toContain('href="#hero"')
})

test("telefon bandı: varsayılan 'Giriş yap' hapı + gizlenen deneme tetikleyicisi; /login'de hap yok (#807)", () => {
  const html = renderToStaticMarkup(createElement(LandingHeader))
  // Bun'da CSS-module sınıf adları boş döner; yapıyı sayarak doğrula.
  const loginLinks = (markup: string) => markup.match(/<a [^>]*href="\/login"/g)?.length ?? 0
  expect(loginLinks(html)).toBe(2) // masaüstü metin bağlantısı + telefon hapı
  expect(html).toMatch(/<a data-slot="button"[^>]*href="\/login"/)
  expect(html).toMatch(/<span>(<a [^>]*href="\/register"[^>]*>Ücretsiz deneyin)/)
  const trial = renderToStaticMarkup(createElement(LandingHeader, { mobileAction: "trial" }))
  expect(loginLinks(trial)).toBe(1)
  expect(trial).not.toMatch(/<a data-slot="button"[^>]*href="\/login"/)

  const css = readFileSync(join(import.meta.dir, "site-header.module.css"), "utf8")
  const phone = css.slice(css.indexOf("@media (max-width: 640px)"))
  expect(phone).toContain(".acts .loginPill {\n    display: inline-flex;")
  expect(phone).toContain(".acts .trialNav {\n    display: none;")
  const site = readFileSync(join(import.meta.dir, "site-header.tsx"), "utf8")
  expect(site).toContain('mobileAction={pathname === "/login" ? "trial" : "login"}')
})

test("fiyat bölümü pakete ek olarak canlı ek özellik fiyatlarını ve Yakında satırlarını gösterir (#1054)", () => {
  const html = render(createElement(Price))
  expect(html).toContain("Ek özellikler")
  expect(html).toContain('id="fiyat-ek-t"')
  const offers = getPublicAddonOffers()
  for (const offer of offers) {
    expect(html).toContain(offer.name)
    if (offer.live) expect(html).toContain(offer.monthlyLabel ?? "")
  }
  expect(html).toContain("Ek şube başına")
  expect(html.match(/Yakında/g)).toHaveLength(offers.filter((o) => !o.live).length)
  expect(html.match(/Ek şube başına/g)).toHaveLength(1)
})

test("üst bant yalnız ana sayfada üste biner, aşağı kaydırınca gizlenir, odak halkası çift halka (#1531)", () => {
  const dir = join(import.meta.dir)
  const site = readFileSync(join(dir, "site-header.tsx"), "utf8")
  expect(site).toContain('const overlay = pathname === "/"')
  expect(site).toContain("overlay={overlay}")
  // kaydırma yönü: aşağı gizler, yukarı gösterir; odak bandın içindeyken görünür kalır
  expect(site).toContain("setHidden(delta > 0)")
  expect(site).toContain("SCROLL_DELTA")
  expect(site).toContain("focusin")
  expect(site).toContain("{ passive: true }")
  // "Ücretsiz deneyin" zemine uyar: hero bandın altındayken true (SSR başlangıcı), geçince false
  expect(site).toContain("useState(true)")
  expect(site).toContain("setOverHero(entry.isIntersecting)")
  expect(site).toContain("IntersectionObserver")
  expect(site).not.toMatch(/solid|pastHero/)
  const header = readFileSync(join(dir, "landing-header.tsx"), "utf8")
  expect(header).toContain("overlay && styles.overlay")
  expect(header).toContain("overlay && hidden && styles.hidden")
  expect(header).toContain('tone={overlay ? "on-gradient" : "default"}')
  expect(header).toContain("data-over-hero")
  expect(header).toContain('tone={overlay && overHero ? "on-gradient" : "primary"}')
  const css = readFileSync(join(dir, "site-header.module.css"), "utf8")
  expect(css).toMatch(/\.overlay\s*\{[^}]*position:\s*fixed/)
  expect(css).toMatch(/\.overlay\s*\{[^}]*transition:\s*transform 0\.45s/)
  expect(css).toMatch(/\.hidden\s*\{[^}]*translateY\(-100%\)/)
  expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.overlay,[\s\S]*?transition:\s*none/)
  const focus = css.match(/\.overlay\.overlay a:focus-visible\s*\{([^}]*)\}/)?.[1] ?? ""
  expect(focus).toMatch(/outline:\s*2px solid var\(--mk-surface\)/)
  expect(focus).toMatch(/box-shadow:\s*0 0 0 2px var\(--hero-3\)/)
  expect(css).not.toContain("onHero")
  expect(css).toMatch(/\.trialNav \[data-slot="button"\][\s\S]*?transition:\s*background-color 0\.2s/)
  expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*?\.trialNav \[data-slot="button"\][\s\S]*?transition:\s*none/)
  // katı bantta (diğer sayfalar) odak: mavi outline
  expect(css).toMatch(/\.top a:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--mk-blue\)/)
})

test("kaydırma efekti: sunucu HTML'i gizlemez, gizlilik hidrasyon sonrası ve hareket tercihine bağlı (#1540)", () => {
  const html = render(createElement(Features), createElement(Move), createElement(Price))
  expect(html).not.toContain("data-reveal")
  expect(html).not.toMatch(/opacity:\s*0/)

  const reveal = readFileSync(join(process.cwd(), "src/components/shared/reveal.tsx"), "utf8")
  expect(reveal).toContain("deferred")
  expect(reveal).toMatch(/deferred\s*\?\s*undefined/)

  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8")
  const motion = css.match(/@media \(prefers-reduced-motion: no-preference\)\s*\{[\s\S]*?\n\}/)?.[0] ?? ""
  expect(motion).toContain('[data-reveal="pending"]')
  expect(motion).toContain("cubic-bezier(0.22, 1, 0.36, 1)")

  const landingCss = readFileSync(join(process.cwd(), "src/components/marketing/landing/landing.module.css"), "utf8")
  expect(landingCss).toMatch(
    /@supports \(animation-timeline: scroll\(\)\)\s*\{\s*@media \(prefers-reduced-motion: no-preference\)\s*\{[\s\S]*?animation-timeline: scroll\(/,
  )
})

test("landing framer-motion içe aktarmaz (BAK-165)", () => {
  const dir = join(process.cwd(), "src/components/marketing/landing")
  for (const f of ["features", "move", "price", "hero", "faq", "final-cta"]) {
    expect(readFileSync(join(dir, `${f}.tsx`), "utf8")).not.toContain("framer-motion")
  }
})
