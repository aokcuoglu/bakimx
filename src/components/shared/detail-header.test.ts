import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { DetailHeader, type DetailHeaderAction } from "./detail-header"

/**
 * #1365 — paylaşılan detay başlığı: kimlik + durum + tek birincil + ⋯.
 * İş emrine özgü iddialar `orders/detail-header.test.ts`te kalır.
 */
const read = (...parts: string[]) => readFileSync(join(import.meta.dir, ...parts), "utf8")
const HEADER = read("detail-header.tsx")
const CSS = read("detail-header.module.css")
const CUSTOMER = read("..", "customers", "customer-detail.tsx")
const VEHICLE = read("..", "vehicles", "vehicle-detail.tsx")

test("breadcrumb yalnız backHref verilince çizilir (PageFrame'e kayıtlı sayfalarda ikinci yol satırı yok)", () => {
  expect(HEADER).toContain("backHref?: string")
  expect(HEADER).toContain('{backHref ? (\n        <nav aria-label="Sayfa yolu"')
  // Boş grid satırı aralık almasın diye breadcrumb'sız düzen ayrı tanımlı.
  expect(HEADER).toContain("!backHref && styles.noCrumb")
  expect(CSS).toContain(".noCrumb {")
})

test("başlık etiketi titleAs ile seçilir; kaynakta sabit <h1 yok", () => {
  expect(HEADER).toContain('titleAs?: "h1" | "h2"')
  expect(HEADER).toContain('titleAs = "h1"')
  expect(HEADER).toContain("const TitleTag = titleAs")
  expect(HEADER).not.toContain("<h1")
  expect(CSS).toContain(".title.titleCompact {")
})

test("başlık eski çoklu-düğme kalıbını taşımaz: navy / foreground / telefonda gizli etiket yok", () => {
  expect(HEADER).not.toContain('variant="navy"')
  expect(HEADER).not.toContain('variant="foreground"')
  expect(HEADER).not.toContain("hidden sm:inline")
})

test("bağlantı aksiyonları gerçek <a>: birincil Button asChild, menüde DropdownMenuItem asChild", () => {
  expect(HEADER).toContain('<Button variant="default" size="lg" className="min-w-0 flex-1 sm:flex-none" asChild>\n              <Link href={primary.href}>')
  expect(HEADER).toContain("<DropdownMenuItem\n                          asChild")
  expect(HEADER).toContain("<Link href={a.href}>")
  // Bağlantı aksiyonu pasif olamaz (tip düzeyinde).
  expect(HEADER).toContain("{ href: string; onClick?: never; disabled?: never; disabledReason?: never }")
})

test("CSS modülünde `.sub` adı yok (bun testte String.prototype.sub döner)", () => {
  expect(CSS).not.toMatch(/^\.sub\s*\{/m)
  expect(CSS).toContain(".subline {")
  // Kart yüzeyi ince halkalı beyaz (GetirBakım paneli, #1541): kenarlık değil halka.
  const card = CSS.slice(CSS.indexOf(".card {"), CSS.indexOf("}", CSS.indexOf(".card {")))
  expect(card).toContain("background:var(--card)")
  expect(card).toContain("var(--radius-panel)")
  expect(card).toContain("box-shadow:var(--surface-ring)")
  expect(card).not.toContain("border:")
})

test("meta bağlantısı uzun e-postada taşmaz; dokunma hedefi kendisi, .hit çakışması yok", () => {
  const link = HEADER.slice(HEADER.indexOf("export function DetailHeaderLink"))
  expect(link).toContain("min-w-0 max-w-full")
  expect(link).toContain('<span className="min-w-0 break-all">')
  expect(link).toContain("min-h-(--control-h)")
  expect(link).not.toContain("styles.hit")
  expect(CSS).toContain(".card .subline { row-gap:12px; }")
})

test("kart yüzeyinde alt satır ≥640'ta da iki satıra kadar kırılır; iş emri tek satır kalır", () => {
  const wide = CSS.slice(CSS.indexOf("@media (min-width:640px)"))
  expect(wide).toContain(".subText { display:block; -webkit-line-clamp:unset; text-overflow:ellipsis; white-space:nowrap; }")
  expect(wide).toContain(".card .subText { display:-webkit-box; -webkit-line-clamp:2; white-space:normal; }")
})

test("müşteri: birleştirme penceresi kapanınca odak ⋯'ye döner", () => {
  expect(CUSTOMER).toContain("rememberOpener={rememberFocus}")
  expect(CUSTOMER).toContain("onCloseAutoFocus={returnFocusOnClose}")
  expect(read("..", "customers", "merge-customer-dialog.tsx")).toContain(
    '<DialogContent className="sm:max-w-lg" onCloseAutoFocus={onCloseAutoFocus}>',
  )
})

test("müşteri ve araç detayı paylaşılan başlığı kart yüzeyinde, breadcrumb'sız kullanır", () => {
  for (const source of [CUSTOMER, VEHICLE]) {
    expect(source).toContain("<DetailHeader")
    expect(source).toContain('surface="card"')
    expect(source).not.toContain("backHref=")
    expect(source).not.toContain("rounded-lg border border-border bg-card p-4 sm:p-5")
    expect(source).not.toContain('variant="navy"')
    expect(source).not.toContain("hidden sm:inline")
  }
  // Araç sayfasının h1'i (plaka) PageFrame'de; içerik başlığı h2.
  expect(VEHICLE).toContain('titleAs="h2"')
  expect(VEHICLE).not.toContain("VehicleIdentity")
  // Müşteri sayfasının h1'i (müşteri adı) PageFrame'de; içerikte başlık yok.
  const customerHeader = CUSTOMER.slice(CUSTOMER.indexOf("<DetailHeader"), CUSTOMER.indexOf("actions={headerActions}"))
  expect(customerHeader).toContain("leading={")
  expect(customerHeader).not.toMatch(/^\s+title=/m)
})

test("tek birincil eylem: Yeni Araç Kabul; kalanlar ⋯ menüsünde", () => {
  for (const source of [CUSTOMER, VEHICLE]) {
    const actions = source.slice(source.indexOf("const headerActions: DetailHeaderAction[]"))
    expect(actions.match(/tone: "primary"/g)).toHaveLength(1)
    expect(actions).toMatch(/label: "Yeni Araç Kabul",\n\s+tone: "primary"/)
  }
  expect(VEHICLE).toContain('label: "Düzenle", tone: "secondary", icon: Pencil, href: `/vehicles/${v.id}/edit`')
  expect(VEHICLE).toContain('label: "Pasaport", tone: "secondary", icon: ScrollText, href: `/vehicles/${v.id}/passport`')
  expect(CUSTOMER).toContain('label: "Düzenle", tone: "secondary", icon: Pencil, onClick: () => setEditing(true)')
})

test("birleştirme eylemi yalnız canMerge iken diziye girer (yetki CSS ile değil, dizide)", () => {
  const gate = CUSTOMER.slice(CUSTOMER.indexOf("  if (canMerge) {\n    headerActions.push("))
  const block = gate.slice(0, gate.indexOf("\n  }\n"))
  expect(block).toContain('key: "merge"')
  expect(block).toContain("onClick: () => setMerging(true)")
  expect(CUSTOMER.match(/key: "merge"/g)).toHaveLength(1)
  // `?edit=1` düzenleme kipini hâlâ açar.
  expect(CUSTOMER).toContain("useState<boolean>(!!showEditInitially)")
})

/**
 * Kaynak taramasının göremediği çıktı: PageFrame'e kayıtlı sayfa biçimi (backHref
 * yok, titleAs="h2") gerçekten yol satırı ve h1 üretmez; bağlantı birincil
 * eylem gerçek `<a href>` olarak çizilir.
 */
describe("çizim", () => {
  const linkPrimary: DetailHeaderAction[] = [
    { key: "new", label: "Yeni Araç Kabul", tone: "primary", href: "/intakes/new?vehicleId=v1" },
  ]

  test("backHref yoksa <nav> yok; titleAs=h2 → <h2>, h1 yok; href birincil → <a>", () => {
    const html = renderToStaticMarkup(
      createElement(DetailHeader, {
        surface: "card",
        plate: "34ABC123",
        title: "Fiat Egea",
        titleAs: "h2",
        subline: "2020 · Örnek Müşteri",
        actions: linkPrimary,
      }),
    )
    expect(html).not.toContain("<nav")
    expect(html).not.toContain("<h1")
    expect(html).toMatch(/<h2[^>]*>Fiat Egea<\/h2>/)
    expect(html).toMatch(/<a[^>]*href="\/intakes\/new\?vehicleId=v1"[^>]*>[\s\S]*Yeni Araç Kabul[\s\S]*<\/a>/)
    expect(html).not.toMatch(/<button[^>]*>[^<]*Yeni Araç Kabul/)
  })

  test("backHref verilince yol satırı ve varsayılan h1 çizilir (iş emri biçimi)", () => {
    const html = renderToStaticMarkup(
      createElement(DetailHeader, {
        plate: "34ABC123",
        title: "Fiat Egea",
        subline: "Örnek Müşteri",
        backHref: "/orders",
        actions: [{ key: "go", label: "İşleme Al", tone: "primary", onClick: () => {} }],
      }),
    )
    expect(html).toContain('<nav aria-label="Sayfa yolu"')
    expect(html).toMatch(/<h1[^>]*>Fiat Egea<\/h1>/)
    expect(html).toMatch(/<button[^>]*>[\s\S]*İşleme Al[\s\S]*<\/button>/)
  })
})
