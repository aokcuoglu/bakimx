import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "../..")
const row = readFileSync(join(root, "components/parts/getirbakim-product-row.tsx"), "utf8")
const results = readFileSync(join(root, "components/parts/tecdoc-search-results.tsx"), "utf8")
const picker = readFileSync(join(root, "components/parts/tecdoc-part-picker.tsx"), "utf8")
const input = readFileSync(join(root, "components/parts/part-search-input.tsx"), "utf8")
const grid = readFileSync(join(root, "components/orders/parts-labor-grid.tsx"), "utf8")
const article = readFileSync(join(root, "components/parts/tecdoc-article-row.tsx"), "utf8")

test("GetirBakım satırı seçilebilir ve UNAVAILABLE satır seçilmez", () => {
  expect(row).toContain("onSelect?: () => void")
  expect(row).toContain("isGetirbakimSelectable")
  expect(row).toContain('if (selectable)')
  expect(row).toContain('<Button type="button" variant="ghost" onClick={onSelect}')
  expect(row).toContain('return <div className={rowClass}>{body}</div>')
  expect(row).toContain("GETIRBAKIM_SOURCE_LABEL")
})

test("TecDoc ve GetirBakım ayrı bölüm + kaynak rozeti ile ayrılır", () => {
  expect(results).toContain("TECDOC_SOURCE_LABEL")
  expect(results).toContain("GETIRBAKIM_SOURCE_LABEL")
  expect(results).toContain("nestGetirbakimUnderArticles")
  expect(results).not.toContain("visibleBakimx.length + visibleGetirbakim.length")
  expect(article).toContain("TECDOC_SOURCE_LABEL")
  expect(article).toContain("getirbakimMatches")
})

test("picker ve satır içi arama GetirBakım kalemini ekler", () => {
  expect(picker).toContain("onSelectGetirbakim")
  expect(input).toContain("onSelectGetirbakimProduct")
  expect(input).not.toContain("pointer-events-none block p-0")
  expect(grid).toContain("getirbakimDraft")
  expect(grid).toContain("onSelectGetirbakimProduct")
  expect(grid).toContain("onSelectGetirbakim")
  expect(grid).toContain('source: "getirbakim"')
})

test("askGetirbakimSource yalnız kaynak sorusunu soranlardan verilir (#1149, #1359)", () => {
  expect(input).toContain("askGetirbakimSource = false")
  const holders: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.tsx$/.test(entry.name) && readFileSync(full, "utf8").includes("askGetirbakimSource")) {
        holders.push(entry.name)
      }
    }
  }
  walk(root)
  expect(holders.sort()).toEqual(["part-add-form.tsx", "part-search-input.tsx", "parts-labor-grid.tsx"])
  // Izgarada yalnız "Kalemi düzenle" araması sorar (#1359); satırı doğrudan
  // GetirBakım kalemi yazan composer vermez (UNAVAILABLE satır seçilemez kalır).
  const askIndex = grid.indexOf("askGetirbakimSource")
  expect(grid.indexOf("askGetirbakimSource", askIndex + 1)).toBe(-1)
  expect(askIndex).toBeGreaterThan(grid.indexOf("function EditItemSearch("))
  expect(grid.indexOf("function EditItemSearch(")).toBeGreaterThan(-1)
})

test("GetirBakım seçimi kaynak sorusunu açarken arama listesini kapatır (#1359)", () => {
  // Liste denetimli; açık kalırsa (telefon alt sayfası) ilk Escape kaynak
  // penceresini değil listeyi kapatır.
  expect(input).toContain("open={listOpen}")
  expect(input).toContain("onOpenChange={setListOpen}")
  expect(input).toMatch(/onSelectGetirbakimProduct\?\.\(s\.product, s\.stockPart\)\s*\n\s*if \(askGetirbakimSource\) setListOpen\(false\)/)
})
