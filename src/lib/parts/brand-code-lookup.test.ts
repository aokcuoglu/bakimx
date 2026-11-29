import { describe, expect, test } from "bun:test"
import {
  lookupView,
  mergeBrandOptions,
  pickCodeMatch,
  type CatalogLookupArticle,
  type PartCodeLookupResult,
} from "./brand-code-lookup"

const stockPart = (over: Partial<{ id: string; sku: string | null; brand: string | null }> = {}): PartCodeLookupResult => ({
  source: "stock",
  part: {
    id: over.id ?? "s1",
    name: "Yağ filtresi",
    sku: over.sku === undefined ? "C27125" : over.sku,
    oemNo: null,
    brand: over.brand === undefined ? "Mann" : over.brand,
    stockQty: 4,
    unit: "adet",
    salePrice: 15000,
  },
})

const article: CatalogLookupArticle = {
  tecdocArticleId: 9,
  articleNo: "C 27 125",
  productName: "Yağ filtresi",
  supplierName: "MANN-FILTER",
  supplierId: 1,
  imageUrl: "https://img/x.png",
  categoryId: 5,
}

describe("mergeBrandOptions", () => {
  test("aynı markayı büyük/küçük harf ve aksan duyarsız tek satırda toplar", () => {
    const merged = mergeBrandOptions([
      { source: "stock", brands: [{ name: "Bosch" }, { name: " " }] },
      { source: "bakimx", brands: [{ name: "BOSCH", bakimxBrandId: "b1" }] },
      { source: "catalog", brands: [{ name: "Valeo", tecdocSupplierId: 7 }] },
    ])
    expect(merged.map((b) => b.name)).toEqual(["Bosch", "Valeo"])
    expect(merged[0].sources).toEqual(["stock", "bakimx"])
    expect(merged[0].bakimxBrandId).toBe("b1")
    expect(merged[1].tecdocSupplierId).toBe(7)
  })
})

describe("pickCodeMatch", () => {
  test("kod ayraç ve harf durumu duyarsız birebir eşleşir", () => {
    const hit = pickCodeMatch("mann", "c 27-125", [stockPart()])
    expect(hit?.source).toBe("stock")
  })

  test("alt dize eşleşmesi yok", () => {
    expect(pickCodeMatch("Mann", "C271", [stockPart()])).toBeNull()
    expect(pickCodeMatch("Mann", "C27125X", [stockPart()])).toBeNull()
  })

  test("farklı marka eşleşmez", () => {
    expect(pickCodeMatch("Bosch", "C27125", [stockPart()])).toBeNull()
  })

  test("çok kısa kod ya da boş marka eşleşmez", () => {
    expect(pickCodeMatch("Mann", "C2", [stockPart({ sku: "C2" })])).toBeNull()
    expect(pickCodeMatch("", "C27125", [stockPart()])).toBeNull()
  })

  test("aynı kod birden çok kaynaktaysa stok kartı kazanır", () => {
    const catalog: PartCodeLookupResult = { source: "catalog", article: { ...article, supplierName: "Mann" } }
    expect(pickCodeMatch("Mann", "C27125", [catalog, stockPart()])?.source).toBe("stock")
    expect(pickCodeMatch("Mann", "C27125", [catalog])?.source).toBe("catalog")
  })
})

describe("lookupView", () => {
  test("stok görünümü stok adedini taşır, katalog görseli taşır; maliyet alanı yok", () => {
    const stock = lookupView(stockPart())
    expect(stock.stockQty).toBe(4)
    expect(stock.unitPriceKurus).toBe(15000)
    const catalog = lookupView({ source: "catalog", article })
    expect(catalog.imageUrl).toBe("https://img/x.png")
    expect(catalog.stockQty).toBeNull()
    expect(Object.keys(catalog)).not.toContain("purchasePriceKurus")
    expect(Object.keys(stock)).not.toContain("purchasePriceKurus")
  })
})
