import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table"

// Tablo GetirBakım yönetim paneli `ui/table.tsx` ile aynı görünür (#1542): başlık 40px,
// font-medium + text-foreground, satır hover muted/50, zebra yok. Hizalama ve
// tabular-nums çağrı yerinde (docs/ui-control-sizing.md → Tablo).

function render() {
  return renderToStaticMarkup(
    createElement(
      Table,
      null,
      createElement(TableHeader, null, createElement(TableRow, null, createElement(TableHead, null, "Ad"))),
      createElement(TableBody, null, createElement(TableRow, null, createElement(TableCell, null, "Değer"))),
    ),
  )
}

function classesOf(html: string, slot: string): string[] {
  const match = new RegExp(`<[a-z]+[^>]*data-slot="${slot}"[^>]*>`).exec(html)
  if (!match) throw new Error(`slot bulunamadı: ${slot}`)
  const cls = /class="([^"]*)"/.exec(match[0])
  return (cls?.[1] ?? "").replaceAll("&amp;", "&").split(/\s+/).filter(Boolean)
}

describe("Table — GetirBakım paneli paritesi", () => {
  const html = render()

  test("başlık 40px, font-medium, mürekkep metin", () => {
    const head = classesOf(html, "table-head")
    for (const cls of ["h-10", "font-medium", "text-foreground"]) expect(head).toContain(cls)
    expect(head).not.toContain("h-9")
    expect(head).not.toContain("font-semibold")
  })

  test("satır hover muted/50, hücre p-2", () => {
    expect(classesOf(html, "table-row")).toContain("hover:bg-muted/50")
    expect(classesOf(html, "table-cell")).toContain("p-2")
  })

  test("zebra yok", () => {
    expect(html).not.toContain("even:")
    expect(html).not.toContain("bg-tint")
  })
})
