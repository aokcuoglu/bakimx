import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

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
  // Kart yüzeyi çerçevesiz beyaz.
  const card = CSS.slice(CSS.indexOf(".card {"), CSS.indexOf("}", CSS.indexOf(".card {")))
  expect(card).toContain("background:var(--card)")
  expect(card).toContain("var(--radius-panel)")
  expect(card).not.toContain("border:")
})

test("meta bağlantısı uzun e-postada taşmaz", () => {
  const link = HEADER.slice(HEADER.indexOf("export function DetailHeaderLink"))
  expect(link).toContain("min-w-0 max-w-full")
  expect(link).toContain('<span className="min-w-0 break-all">')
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
