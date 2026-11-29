import { describe, expect, test } from "bun:test"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import {
  MANUAL_IDENTITY,
  buildPurchaseFormData,
  fillFromCatalogArticle,
  fillFromGetirbakimText,
  fillFromLookup,
  fillFromStock,
  isCatalogNameLocked,
  needsStockFitConfirm,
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

describe("needsStockFitConfirm (#157)", () => {
  test("Stoktan eklenen kendi stok kartı onay ister", () => {
    expect(needsStockFitConfirm("stock", fillFromStock(stock).identity)).toBe(true)
  })

  test("manuel satır ve dış alım onay istemez", () => {
    expect(needsStockFitConfirm("stock", MANUAL_IDENTITY)).toBe(false)
    expect(needsStockFitConfirm("purchase", fillFromStock(stock).identity)).toBe(false)
  })
})

describe("isCatalogNameLocked", () => {
  test("yalnız Stoktan kipinde BakımX/GetirBakım kimliği adı kilitler", () => {
    const bakimx = { kind: "bakimx", partId: null, bakimxProductId: "b1", getirbakimProductId: null, tecdocArticleId: null } as unknown as Parameters<typeof isCatalogNameLocked>[1]
    const getirbakim = { ...bakimx, kind: "getirbakim" } as typeof bakimx
    expect(isCatalogNameLocked("stock", bakimx)).toBe(true)
    expect(isCatalogNameLocked("stock", getirbakim)).toBe(true)
    expect(isCatalogNameLocked("purchase", bakimx)).toBe(false)
    expect(isCatalogNameLocked("stock", MANUAL_IDENTITY)).toBe(false)
    expect(isCatalogNameLocked("stock", fillFromStock(stock).identity)).toBe(false)
  })
})

describe("fillFromGetirbakimText (#1149)", () => {
  const gb: GetirbakimProduct = {
    contractVersion: "1.3", sourceProductId: "gb-1", id: "gb-1", partNo: "GDB1330",
    manufacturerPartNumber: { value: "GDB1330", normalized: "GDB1330" }, name: "Fren Balatası", brandName: "TRW",
    categoryName: "Fren", oemNumbers: [], references: [],
    exactFitment: { requestedVehicleTypeId: null, status: "NOT_REQUESTED", matchedVehicleTypeIds: [] },
    fitmentLevel: "unknown", imageUrl: "https://img/x.png", listPriceKurus: 10000, b2bPriceKurus: 9000,
    discountBps: 1000, vatRateBps: 2000, currency: "TRY", stockQty: 0, availability: "UNAVAILABLE", lastSyncedAt: null,
  }

  test("yalnız metin/görsel doldurur; kimlik manuel, fiyat boş", () => {
    const fill = fillFromGetirbakimText(gb)
    expect(fill).toMatchObject({ name: "Fren Balatası", brand: "TRW", sku: "GDB1330", imageUrl: "https://img/x.png", unitPriceKurus: null })
    expect(fill.identity).toEqual(MANUAL_IDENTITY)
    expect(stockLineDraft(input, fill.identity)).toMatchObject({ source: "manual" })
  })

  test("dış alım verisi getirbakimProductId/partId/bakimxProductId taşımaz", () => {
    const fd = buildPurchaseFormData(
      { ...input, orderId: "o1", purchasePriceKurus: 9000, supplierName: "", supplierId: "", purchasedAt: "", purchasedById: "", file: null },
      fillFromGetirbakimText(gb).identity,
    )
    expect(fd.get("getirbakimProductId")).toBeNull()
    expect(fd.get("partId")).toBeNull()
    expect(fd.get("bakimxProductId")).toBeNull()
  })
})
