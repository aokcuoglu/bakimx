import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "../../..")

function read(rel: string) {
  return readFileSync(join(root, rel), "utf8")
}

function walkSrc(dir = join(root, "src"), out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walkSrc(p, out)
    else if (/\.(tsx|ts|css)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

describe("design system radius contract", () => {
  // GetirBakım köşe ölçeği (#1529, #1530): düğme ve girdi 12px, rozet hap,
  // kart/panel/diyalog --radius * 1.4 (16.8px). --radius 12px kalır.
  test("globals.css locks surface=12px, panel/dialog/xl = radius*1.4", () => {
    const css = read("src/app/globals.css")
    expect(css).toContain("--radius-sm: 0.375rem")
    expect(css).toContain("--radius-md: 0.5rem")
    expect(css).toContain("--radius-xl: calc(var(--radius) * 1.4)")
    expect(css).toContain("--radius: 0.75rem;")
    expect(css).toContain("--radius-panel: calc(var(--radius) * 1.4);")
    expect(css).toContain("--radius-dialog: calc(var(--radius) * 1.4);")
  })

  test("shared controls and surfaces keep their measured radii", () => {
    // Düğme girdiyle aynı 12px köşeyi taşır (#1530); hap yalnız rozet/çip.
    const button = read("src/components/ui/button.tsx")
    expect(button).toContain("rounded-(--control-radius)")
    expect(button).not.toContain("rounded-[22px]")
    expect(button).not.toContain("rounded-full")
    expect(read("src/components/ui/input.tsx")).toContain("rounded-(--control-radius)")
    expect(read("src/components/ui/textarea.tsx")).toContain("rounded-(--control-radius)")
    expect(read("src/components/ui/select.tsx")).toContain(
      "gap-1.5 rounded-(--control-radius) border border-input"
    )
    expect(read("src/components/ui/alert.tsx")).toContain("rounded-(--control-radius)")
    expect(read("src/components/shared/bottom-sheet.tsx")).toContain(
      "rounded-t-(--radius-dialog)"
    )

    // GetirBakım yönetim paneliyle birebir yüzeyler (#1541).
    const card = read("src/components/ui/card.tsx")
    expect(card).toContain("rounded-xl bg-card")
    expect(card).toContain("ring-1 ring-foreground/10")
    expect(card).not.toContain("ring-foreground/[0.05]")

    for (const file of ["src/components/ui/dialog.tsx", "src/components/ui/alert-dialog.tsx"]) {
      const dialog = read(file)
      expect(dialog).toContain("rounded-xl bg-popover")
      expect(dialog).toContain("ring-1 ring-foreground/10")
      expect(dialog).not.toContain("shadow-[var(--shadow-dialog)]")
      expect(dialog).not.toContain("ring-popover/60")
    }

    for (const file of ["src/components/ui/dropdown-menu.tsx", "src/components/ui/select.tsx"]) {
      const menu = read(file)
      expect(menu).toContain("rounded-lg bg-popover")
      expect(menu).toContain("shadow-md ring-1 ring-foreground/10")
      expect(menu).not.toContain("shadow-(--shadow-dropdown)")
    }

    expect(read("src/app/globals.css")).toContain("--surface-ring:")
    expect(read("src/components/dashboard/surface.module.css")).toContain("var(--surface-ring)")
    expect(read("src/components/shared/detail-header.module.css")).toContain("var(--surface-ring)")
    expect(read("src/components/orders/order-detail.module.css")).toContain("var(--surface-ring)")
  })

  test("DESIGN.md documents palette and /design gallery exists", () => {
    const designMd = read("DESIGN.md")
    expect(designMd).toContain("## Design Palette")
    expect(designMd).toContain("`/design`")
    expect(designMd).toContain("Karar geçmişi — geçersiz (#878, #898)")
    expect(read("docs/ui-control-sizing.md")).toContain("İç içe köşe")

    const page = read("src/app/design/page.tsx")
    expect(page).toContain("Design System Analysis of BakımX")
    expect(page).toContain('id="palette"')
    expect(page).toContain('id="typography"')
    expect(page).toContain('id="components"')
    expect(page).toContain('id="cards"')
    expect(page).toContain('id="forms"')
    // #888: Input ölçek varyantları galeride görünür.
    expect(page).toContain('data-testid="input-sizes"')
    for (const size of ["lg", "default", "sm", "compact"]) expect(page).toContain(`["${size}", "`)
    expect(page).toContain('id="spacing"')
    expect(page).toContain('id="elevation"')
    expect(page).toContain('id="responsive"')
    expect(page).toContain('index="01"')
    expect(page).toContain("ColorCard")
    expect(page).toContain("Brand & Accent")
  })

  test("panel yarıçapı tek kaynaktan: --radius-panel (#878)", () => {
    expect(read("src/components/dashboard/surface.module.css")).toContain("var(--radius-panel)")
    expect(read("src/components/orders/order-detail.module.css")).toContain("var(--radius-panel)")

    // Uygulama panelleri 14px'in üstüne literal köşe yazmaz; yeni panel token'ı kullanır.
    for (const rel of [
      "src/components/dashboard/surface.module.css",
      "src/components/orders/order-detail.module.css",
      "src/components/orders/parts-labor.module.css",
      "src/components/layout/app-shell.module.css",
    ]) {
      expect({ rel, offenders: read(rel).match(/border-radius:\s*(?:1[4-9]|[2-9]\d)px/g) ?? [] }).toEqual({
        rel,
        offenders: [],
      })
    }

    // Uygulamada 22px köşe yok (düğme de 12px, #1530); pazarlama kendi ölçeğinde.
    const hint = "rounded-[22px] yerine düğmede size/variant, panelde rounded-(--radius-panel) kullan"
    const offenders: string[] = []
    for (const file of walkSrc()) {
      const rel = file.replace(root + "/", "")
      if (rel.startsWith("src/components/marketing/")) continue
      if (readFileSync(file, "utf8").includes("rounded-[22px]")) offenders.push(`${rel}: ${hint}`)
    }
    expect(offenders).toEqual([])
  })

  test("src has no panel-scale rounded-2xl/3xl outside Badge pills", () => {
    const offenders: string[] = []
    for (const file of walkSrc()) {
      if (file.endsWith(`${join("components", "ui", "badge.tsx")}`)) continue
      const src = readFileSync(file, "utf8")
      if (
        src.includes("rounded-2xl") ||
        src.includes("rounded-3xl") ||
        src.includes("rounded-[20px]") ||
        src.includes("rounded-[2rem]")
      ) {
        offenders.push(file.replace(root + "/", ""))
      }
    }
    expect(offenders).toEqual([])
  })
})

describe("pazarlama köşeleri değişmedi (#878)", () => {
  // Uygulama ölçeği bir kademe indi; landing ve pazarlama kiti piksel piksel aynı kalır.
  test("--mk-r-* değerleri GetirBakım vitrin köşelerinde (#1531)", () => {
    const css = read("src/app/globals.css")
    expect(css).toContain("--mk-r-input: 12px;")
    expect(css).toContain("--mk-r-card: 22px;")
    expect(css).toContain("--mk-r-tile: 17px;")
    expect(css).toContain("--mk-r-box: 22px;")
    expect(css).toContain("--mk-r-modal: 22px;")
  })

  test("/design pazarlama vitrini --radius'u 16px'e sabitler", () => {
    expect(read("src/app/design/marketing-kit.tsx")).toContain("[--radius:1rem]")
  })

  test("çerez bandı ikon kutusu daire kalır (32px kutuda eski 16px köşe)", () => {
    const cookie = read("src/components/cookie-consent/cookie-consent.tsx")
    expect(cookie).toContain("size-8 shrink-0 items-center justify-center rounded-full border")
  })
})

describe("pazarlama kiti vitrini (#781)", () => {
  test("/design pazarlama kiti bölümünü ve tüm kit bileşenlerini gösterir", () => {
    expect(read("src/app/design/page.tsx")).toContain('id="marketing"')
    const showcase = read("src/app/design/marketing-kit.tsx")
    for (const name of ["PillButton", "TextLink", "RoundIconButton", "Wordmark", "FeatureTile", "PhotoCard", "NumberedSteps", "CheckList", "PriceBlock", "FaqAccordion", "FloatingField", "SuccessState"]) {
      expect(showcase).toContain(name)
    }
  })

  test("tasarım belgesi pazarlama ölçeğini ve token'ları belgeler", () => {
    const doc = read("docs/design-pattern-esantral.md")
    expect(doc).toContain("## 7. Pazarlama ölçeği")
    const css = read("src/app/globals.css")
    for (const token of css.match(/--mk-[a-z0-9-]+(?=:)/g) ?? []) expect(doc).toContain(token)
  })
})
