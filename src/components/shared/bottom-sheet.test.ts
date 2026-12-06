import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { TOAST_TOP_LANE_PX } from "@/components/ui/toast-layer"

const read = (p: string) => readFileSync(p, "utf8")

describe("alt sayfa kapatma düğmesi (#1060)", () => {
  test("BottomSheet Sheet'in kendi kapatma düğmesini gizlemez", () => {
    expect(read("src/components/shared/bottom-sheet.tsx")).not.toContain("showCloseButton={false}")
  })

  test("Sheet kapatma düğmesi Türkçe adlı ve telefonda 44px (size=icon)", () => {
    const sheet = read("src/components/ui/sheet.tsx")
    expect(sheet).toContain('<span className="sr-only">Kapat</span>')
    expect(sheet).not.toContain('size="icon-sm"')
  })

  test("iş ekranı alt sayfaları showCloseButton={false} vermez", () => {
    for (const f of [
      "src/components/technician/work-screen/work-sheets.tsx",
      "src/components/technician/technician-order-detail.tsx",
      "src/components/orders/parts-labor-grid.tsx",
    ]) {
      expect(read(f)).not.toContain("showCloseButton={false}")
    }
  })
})

/**
 * #1092 — klavyeye duyarlı alt sayfa. iOS Safari / Android Chrome klavye açılınca
 * yalnız `visualViewport`u daraltır; alt sayfa görünür alanı izleyip klavyenin üst
 * kenarına oturur. Klavye açan formlar tam boy (`size="full"`) açılır.
 */
describe("klavyeye duyarlı alt sayfa (#1092)", () => {
  const sheet = read("src/components/shared/bottom-sheet.tsx")

  test("BottomSheet görünür alanı izler ve altını klavyeye oturtur", () => {
    expect(sheet).toContain('import { useVisualViewportBox } from "@/hooks/use-visual-viewport-box"')
    expect(sheet).toContain("useVisualViewportBox(open ?? true)")
    expect(sheet).toContain("bottom: box.bottom > 0 ? `${box.bottom}px` : undefined")
    expect(sheet).toContain("style={style}")
    // Odaktaki alan klavye açılınca görünür kalır.
    expect(sheet).toContain('active.scrollIntoView({ block: "nearest" })')
  })

  test("tam boy, Sheet tabanının data-[side=bottom]:h-auto sınıfını aynı variantla ezer", () => {
    expect(read("src/components/ui/sheet.tsx")).toContain("data-[side=bottom]:h-auto")
    expect(sheet).toContain('"data-[side=bottom]:h-[calc(100dvh-var(--bottom-sheet-top-gap))]"')
    expect(sheet).toContain('"max-h-[85vh]"')
    expect(sheet).toContain('export type BottomSheetSize = "auto" | "full"')
    expect(sheet).toContain('size = "auto"')
  })

  test('sheetSize="auto" yalnız izinli listedeki kısa seçim pencerelerinde', () => {
    const allowed = ["getirbakim-source-dialog.tsx"]
    const holders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.tsx$/.test(entry.name) && readFileSync(full, "utf8").includes('sheetSize="auto"')) holders.push(entry.name)
      }
    }
    walk(join(process.cwd(), "src"))
    expect(holders.sort()).toEqual(allowed)
  })

  test("klavye açan formlar tam boy açılır: FormSurface ve Parça/İşçilik ekleme", () => {
    const surface = read("src/components/shared/form-surface.tsx")
    // #1149: boy `sheetSize` ile seçilir; VARSAYILAN tam boydur (alan formları değişmedi).
    expect(surface).toContain('sheetSize = "full"')
    expect(surface).toMatch(/<BottomSheet[\s\S]*?size=\{sheetSize\}/)
    const grid = read("src/components/orders/parts-labor-grid.tsx")
    const add = grid.slice(grid.lastIndexOf("<BottomSheet"), grid.lastIndexOf("<BottomSheet") + 400)
    expect(add).toContain('size="full"')
  })

  test("global viewport ayarı değişmez (interactive-widget yok)", () => {
    expect(read("src/app/layout.tsx")).not.toContain("interactive-widget")
  })
})

/**
 * #1099 — klavye açıkken alt sayfa "odak kipi"ne geçer: telefonda klavyeyle
 * kalan ~450 px'in çoğu girdiye ve listeye kalsın.
 */
describe("alt sayfa odak kipi (#1099)", () => {
  const sheet = read("src/components/shared/bottom-sheet.tsx")
  const grid = read("src/components/orders/parts-labor-grid.tsx")
  const search = read("src/components/parts/part-search-input.tsx")
  const vin = read("src/components/parts/vin-link-prompt.tsx")
  const partForm = read("src/components/parts/part-add-form.tsx")

  test("klavye durumu bağlamla içeriğe iner; açıklama ekran okuyucuya kalır, footer safe-area'sız sıkışır", () => {
    expect(sheet).toContain("export function useBottomSheetKeyboard(): boolean | null")
    expect(sheet).toContain("<BottomSheetKeyboardContext.Provider value={keyboard}>")
    expect(sheet).toContain('<SheetDescription className={cn(keyboard && "sr-only")}>')
    expect(sheet).toContain('keyboard ? "px-4 py-2" : "p-4 safe-area-bottom"')
    expect(sheet).toContain('data-keyboard={keyboard ? "open" : undefined}')
  })

  test("HideOnSheetKeyboard söküp takmaz (display:none) — içerideki durum korunur", () => {
    expect(sheet).toContain('<div className={keyboard ? "hidden" : undefined}>{children}</div>')
  })

  test("Parça ekle: VIN uyarısı tek satırlık kart, kip geçişi ve kart klavyede gizlenir", () => {
    expect(grid).toContain('<VinLinkPrompt vehicle={vehicle} variant="card" />')
    expect(grid).not.toContain("Araç katalogla eşleşmediği için araca özel parça araması sınırlı")
    expect(grid.match(/<HideOnSheetKeyboard>/g)?.length).toBeGreaterThanOrEqual(1)
    expect(vin).toContain("export function CatalogUnlinkedCard")
    // Tonlu zemin + -strong ikincil metin aynı literal'de (theme-tokens kapısı).
    expect(vin).toContain("bg-warning/10 px-3 py-2 text-xs text-muted-foreground-strong")
  })

  test("alt sayfadaki parça aramasında liste yukarı dönmez", () => {
    expect(search).toContain('const SHEET_COLLISION = { side: "none", align: "shift", fallbackAxisSide: "none" } as const')
    expect(search).toContain("collisionAvoidance={inBottomSheet || stayBelow ? SHEET_COLLISION : undefined}")
    expect(read("src/components/ui/autocomplete.tsx")).toContain("collisionAvoidance={collisionAvoidance}")
  })

  test("PartAddForm (telefon alt sayfası yüzeyi): kip anahtarı, Ada göre ara ve VIN notu klavyede gizlenir", () => {
    // Kip anahtarı + "Ada göre ara" tetikleyicisi + VIN/katalog notları: her biri sarmalanır.
    expect(partForm.match(/<HideOnSheetKeyboard>/g)?.length).toBeGreaterThanOrEqual(4)
    expect(partForm).toMatch(/<HideOnSheetKeyboard>\s*<ToggleGroup/)
    expect(partForm).toMatch(/<HideOnSheetKeyboard>\s*<CollapsibleTrigger asChild>/)
    expect(partForm).toContain('<VinLinkPrompt vehicle={vehicle} variant="card" />')
    expect(partForm).toContain("<CatalogLockedNote showUpsell />")
  })

  test("PartAddForm: marka listesi alt sayfada yukarı dönmez (SHEET_COLLISION)", () => {
    expect(partForm).toContain('collisionAvoidance={surface === "sheet" ? SHEET_COLLISION : undefined}')
    expect(partForm).toContain("SHEET_COLLISION")
  })
})

describe("tam boy alt sayfa toast şeridinin altından başlar (#1333)", () => {
  const sheet = read("src/components/shared/bottom-sheet.tsx")

  test("<1024px üst pay = TOAST_TOP_LANE_PX, ≥1024px eski pay", () => {
    expect(TOAST_TOP_LANE_PX).toBe(100)
    expect(sheet).toContain(`[--bottom-sheet-top-gap:calc(${TOAST_TOP_LANE_PX}px+env(safe-area-inset-top))]`)
    expect(sheet).toContain("lg:[--bottom-sheet-top-gap:max(2.5rem,env(safe-area-inset-top)+0.75rem)]")
  })

  test("klavye açıkken hesaplanan yükseklik de aynı payı kullanır", () => {
    expect(sheet).toContain("height: `calc(${box.available}px - ${FULL_TOP_GAP_VAR})`")
  })
})
