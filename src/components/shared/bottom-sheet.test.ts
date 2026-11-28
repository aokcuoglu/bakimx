import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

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
    expect(sheet).toContain('size === "full" ? "data-[side=bottom]:h-[calc(100dvh-2.5rem)]" : "max-h-[85vh]"')
    expect(sheet).toContain('export type BottomSheetSize = "auto" | "full"')
    expect(sheet).toContain('size = "auto"')
  })

  test("klavye açan formlar tam boy açılır: FormSurface ve Parça/İşçilik ekleme", () => {
    const surface = read("src/components/shared/form-surface.tsx")
    expect(surface).toMatch(/<BottomSheet[\s\S]*?size="full"/)
    const grid = read("src/components/orders/parts-labor-grid.tsx")
    const add = grid.slice(grid.lastIndexOf("<BottomSheet"), grid.lastIndexOf("<BottomSheet") + 400)
    expect(add).toContain('size="full"')
  })

  test("global viewport ayarı değişmez (interactive-widget yok)", () => {
    expect(read("src/app/layout.tsx")).not.toContain("interactive-widget")
  })
})
