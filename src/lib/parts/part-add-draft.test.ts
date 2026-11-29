import { describe, expect, test } from "bun:test"
import {
  MANUAL_IDENTITY,
  buildPurchaseFormData,
  fillFromCatalogArticle,
  fillFromLookup,
  fillFromStock,
  stockLineDraft,
  toOrderItemUnit,
  type PartLineInput,
} from "./part-add-draft"

const input: PartLineInput = {
  name: "  Yağ filtresi ",
  sku: " C27125 ",
  brand: " Mann ",
  unit: "adet",
  quantity: 2,
  unitPriceKurus: 15000,
}

const stock = {
  id: "stock-1",
  name: "Yağ filtresi",
  sku: "C27125",
  oemNo: null,
  brand: "Mann",
  stockQty: 3,
  unit: "adet",
  salePrice: 15000,
}

describe("stockLineDraft", () => {
  test("stok kartı seçimi partId taşır (stok düşümü sunucuda)", () => {
    const draft = stockLineDraft(input, fillFromStock(stock).identity)
    expect(draft.__partId).toBe("stock-1")
    expect(draft.source).toBe("manual")
    expect(draft.name).toBe("Yağ filtresi")
    expect(draft.sku).toBe("C27125")
  })

  test("kimliksiz (serbest) kalem partId/katalog taşımaz", () => {
    const draft = stockLineDraft(input, MANUAL_IDENTITY)
    expect(draft.__partId).toBeUndefined()
    expect(draft.tecdocArticleId).toBeUndefined()
    expect(draft.source).toBe("manual")
  })

  test("katalog seçimi tecdocArticleId taşır", () => {
    const fill = fillFromCatalogArticle({
      tecdocArticleId: 9,
      articleNo: "C27125",
      productName: "Yağ filtresi",
      supplierName: "Mann",
      categoryName: "Filtre",
      categoryId: 4,
      imageUrl: null,
    } as Parameters<typeof fillFromCatalogArticle>[0])
    const draft = stockLineDraft(input, fill.identity)
    expect(draft.source).toBe("catalog")
    expect(draft.tecdocArticleId).toBe(9)
  })
})

describe("buildPurchaseFormData", () => {
  const base = {
    ...input,
    orderId: "o1",
    purchasePriceKurus: 9000,
    supplierName: " Oto Yedek ",
    supplierId: "",
    purchasedAt: "",
    purchasedById: "",
    file: null,
  }

  test("stok kartı seçilmiş olsa da partId/bakimxProductId ASLA gönderilmez", () => {
    const fd = buildPurchaseFormData(base, fillFromStock(stock).identity)
    expect(fd.get("partId")).toBeNull()
    expect(fd.get("bakimxProductId")).toBeNull()
    expect(fd.get("getirbakimProductId")).toBeNull()
    expect(fd.get("tecdocArticleId")).toBeNull()
  })

  test("katalog kimliği yalnız tecdocArticleId (+kategori) olarak gider", () => {
    const fd = buildPurchaseFormData(base, {
      ...MANUAL_IDENTITY,
      kind: "catalog",
      tecdocArticleId: 9,
      category: "Filtre",
      categoryId: 4,
    })
    expect(fd.get("tecdocArticleId")).toBe("9")
    expect(fd.get("category")).toBe("Filtre")
    expect(fd.get("categoryId")).toBe("4")
  })

  test("alanlar kırpılır; maliyet ve satış fiyatı kuruş olarak yazılır", () => {
    const fd = buildPurchaseFormData(base, MANUAL_IDENTITY)
    expect(fd.get("serviceOrderId")).toBe("o1")
    expect(fd.get("name")).toBe("Yağ filtresi")
    expect(fd.get("supplierName")).toBe("Oto Yedek")
    expect(fd.get("purchasePriceKurus")).toBe("9000")
    expect(fd.get("unitPrice")).toBe("15000")
    expect(fd.get("supplierId")).toBeNull()
  })

  test("satış fiyatı girilmediyse unitPrice gönderilmez", () => {
    const fd = buildPurchaseFormData({ ...base, unitPriceKurus: null }, MANUAL_IDENTITY)
    expect(fd.get("unitPrice")).toBeNull()
  })
})

describe("diğer", () => {
  test("bilinmeyen birim adete düşer", () => {
    expect(toOrderItemUnit("kutu-x")).toBe("adet")
    expect(toOrderItemUnit(null)).toBe("adet")
  })

  test("kod araması stok sonucu stok kimliği ve adedi taşır", () => {
    const fill = fillFromLookup({ source: "stock", part: stock })
    expect(fill.identity.partId).toBe("stock-1")
    expect(fill.stockQty).toBe(3)
  })
})
