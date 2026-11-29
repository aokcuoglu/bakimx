import { describe, expect, it } from "bun:test"
import type { Prisma } from "@prisma/client"
import { FOLD_FROM, FOLD_TO } from "@/lib/tr-search"
import { bakimxBrandCodeIdsQuery, stockBrandCodeQuery } from "./brand-code-sql"

/** Katlama tablosu bind parametreleri düşülür; geriye atölye + katlanmış anahtarlar kalır. */
const bound = (q: Prisma.Sql | null) =>
  q?.values.filter((v) => v !== FOLD_FROM && v !== FOLD_TO)

describe("marka + kod DB daraltması (#1148)", () => {
  it("stok: marka ve kod katlanmış anahtarla bağlanır — 'Mann-Filter' ve 'MANN FILTER' aynı sorguyu üretir", () => {
    const a = stockBrandCodeQuery("w1", "Mann-Filter", "W 712/95")
    const b = stockBrandCodeQuery("w1", "MANN FILTER", "w71295")
    expect(bound(a)).toEqual(["w1", "mannfilter", "w71295", "w71295"])
    expect(bound(b)).toEqual(bound(a))
  })

  it("stok: aksan katlanır (Türkçe marka)", () => {
    expect(bound(stockBrandCodeQuery("w1", "Şahin Öz", "ABC-123"))).toContain("sahinoz")
  })

  it("stok sorgusu atölyeye ve aktifliğe bağlıdır, kolonlar katlanır, ham marka eşitliği yok", () => {
    const sql = stockBrandCodeQuery("w1", "Bosch", "0 986 452")?.sql ?? ""
    expect(sql).toContain('"workshopId" = ?')
    expect(sql).toContain('"isActive" = true')
    expect(sql).toContain("regexp_replace(translate(lower(\"brand\")")
    expect(sql).toContain("regexp_replace(translate(lower(\"sku\")")
    expect(sql).toContain("regexp_replace(translate(lower(\"oemNo\")")
    expect(sql).not.toContain("ILIKE")
  })

  it("BakımX: marka katlanmış eşit, kod SKU ya da OEM numarasında katlanmış eşit", () => {
    const q = bakimxBrandCodeIdsQuery("Mann-Filter", "W 712/95")
    expect(bound(q)).toEqual(["mannfilter", "w71295", "w71295"])
    expect(q?.sql).toContain("unnest(oem_numbers)")
    expect(q?.sql).toContain("regexp_replace(translate(lower(brand_name)")
  })

  it("aranamayacak girdi sorgu üretmez (boş marka / kısa kod)", () => {
    expect(stockBrandCodeQuery("w1", "", "ABC123")).toBeNull()
    expect(stockBrandCodeQuery("w1", "Bosch", "ab")).toBeNull()
    expect(bakimxBrandCodeIdsQuery("  ", "ABC123")).toBeNull()
  })
})
