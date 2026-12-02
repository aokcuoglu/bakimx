import { describe, expect, test } from "bun:test"
import { getirbakimReplacementStep, getirbakimSourceOptions, shouldOpenSupplierPricesAfterAdd } from "./getirbakim-source"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import type { StockPartLite } from "@/lib/parts/suggestions"

const product = (availability: GetirbakimProduct["availability"], stockQty = 0): GetirbakimProduct => ({
  contractVersion: "1.3", sourceProductId: "g1", id: "g1", partNo: "GDB1330", manufacturerPartNumber: null,
  name: "Fren Balatası", brandName: "TRW", categoryName: null, oemNumbers: [], references: [],
  exactFitment: { requestedVehicleTypeId: null, status: "NOT_REQUESTED", matchedVehicleTypeIds: [] },
  fitmentLevel: "unknown", imageUrl: null, listPriceKurus: 1, b2bPriceKurus: 1, discountBps: 0, vatRateBps: 2000,
  currency: "TRY", stockQty, availability, lastSyncedAt: null,
})

const card = (stockQty: number): StockPartLite => ({
  id: "s1", name: "Balata", sku: "GDB1330", oemNo: null, brand: "TRW", stockQty, unit: "adet", salePrice: null,
})

const base = { stockLookupPending: false, canStock: true, canPurchase: true, hasOrder: true }
const by = (options: ReturnType<typeof getirbakimSourceOptions>) => Object.fromEntries(options.map((o) => [o.choice, o]))

describe("getirbakimSourceOptions", () => {
  test("stok kartı + adet: kendi stoğum açık, not adedi söyler", () => {
    const o = by(getirbakimSourceOptions({ ...base, product: product("IN_STOCK", 5), stockPart: card(3) }))
    expect(o.own_stock).toMatchObject({ enabled: true, note: "Stokta 3 adet" })
    expect(o.order).toMatchObject({ title: "GetirBakım'dan sipariş et", enabled: true, note: null })
    expect(o.other_supplier).toMatchObject({ enabled: true })
  })

  test("stok kartında adet yok: kendi stoğum pasif", () => {
    const o = by(getirbakimSourceOptions({ ...base, product: product("IN_STOCK"), stockPart: card(0) }))
    expect(o.own_stock).toMatchObject({ enabled: false, note: "Stok kartında adet yok" })
  })

  test("stok kartı yok: stok düşülmeden eklenir (açık)", () => {
    const o = by(getirbakimSourceOptions({ ...base, product: product("IN_STOCK"), stockPart: null }))
    expect(o.own_stock).toMatchObject({ enabled: true, note: "Stok kartı yok — stok düşülmeden eklenir" })
  })

  test("kart araması sürerken kendi stoğum pasif", () => {
    const o = by(getirbakimSourceOptions({ ...base, product: product("IN_STOCK"), stockPart: null, stockLookupPending: true }))
    expect(o.own_stock.enabled).toBe(false)
  })

  test("UNAVAILABLE: sipariş pasif + not; diğerleri açık", () => {
    const o = by(getirbakimSourceOptions({ ...base, product: product("UNAVAILABLE"), stockPart: card(2) }))
    expect(o.order).toMatchObject({ enabled: false, note: "GetirBakım'da şu anda tedarik edilemiyor" })
    expect(o.own_stock.enabled).toBe(true)
    expect(o.other_supplier.enabled).toBe(true)
  })

  test("SUPPLYABLE stok 0: sipariş açık", () => {
    const o = by(getirbakimSourceOptions({ ...base, product: product("SUPPLYABLE", 0), stockPart: null }))
    expect(o.order.enabled).toBe(true)
  })

  test("teklif (iş emri yok): sipariş yerine 'GetirBakım ürünü olarak ekle'", () => {
    const o = by(getirbakimSourceOptions({ ...base, hasOrder: false, canPurchase: false, product: product("IN_STOCK", 1), stockPart: null }))
    expect(o.order.title).toBe("GetirBakım ürünü olarak ekle")
    expect(o.other_supplier).toBeUndefined()
  })

  test("yalnız dış alım yetkisi: tek seçenek", () => {
    const options = getirbakimSourceOptions({ ...base, canStock: false, product: product("IN_STOCK", 1), stockPart: null })
    expect(options.map((o) => o.choice)).toEqual(["other_supplier"])
  })

  test("stok kartı araması hata verdi: 'kart yok' sayılmaz, seçenek kapanır", () => {
    const o = by(getirbakimSourceOptions({ ...base, stockLookupFailed: true, product: product("IN_STOCK", 1), stockPart: null }))
    expect(o.own_stock).toMatchObject({ enabled: false, note: "Stok kartı kontrol edilemedi" })
    expect(o.order.enabled).toBe(true)
  })

  test("sipariş yetkisi yok (iş emri var): 'GetirBakım ürünü olarak ekle'", () => {
    const o = by(getirbakimSourceOptions({ ...base, canPurchase: false, product: product("IN_STOCK", 1), stockPart: null }))
    expect(o.order.title).toBe("GetirBakım ürünü olarak ekle")
  })

  test("dış alım yetkisi yoksa 'Başka tedarikçiden aldım' sunulmaz", () => {
    const options = getirbakimSourceOptions({ ...base, canPurchase: false, product: product("IN_STOCK", 1), stockPart: null })
    expect(options.map((o) => o.choice)).toEqual(["own_stock", "order"])
  })
})

describe("shouldOpenSupplierPricesAfterAdd", () => {
  test("yalnız sipariş yolunda, iş emrinde ve yetkiliyken açılır", () => {
    expect(shouldOpenSupplierPricesAfterAdd({ choice: "order", hasOrder: true, canProcure: true })).toBe(true)
    expect(shouldOpenSupplierPricesAfterAdd({ choice: "order", hasOrder: false, canProcure: true })).toBe(false)
    expect(shouldOpenSupplierPricesAfterAdd({ choice: "order", hasOrder: true, canProcure: false })).toBe(false)
    expect(shouldOpenSupplierPricesAfterAdd({ choice: "own_stock", hasOrder: true, canProcure: true })).toBe(false)
    expect(shouldOpenSupplierPricesAfterAdd({ choice: "other_supplier", hasOrder: true, canProcure: true })).toBe(false)
  })
})

describe("Kalemi düzenle'de kaynak seçimi (#1359)", () => {
  test("değiştirmede 'Başka tedarikçiden aldım' sunulmaz; sipariş başlığı eklemedekiyle aynı", () => {
    const options = getirbakimSourceOptions({ ...base, replacing: true, product: product("IN_STOCK", 1), stockPart: card(2) })
    expect(options.map((o) => o.choice)).toEqual(["own_stock", "order"])
    expect(by(options).order.title).toBe("GetirBakım'dan sipariş et")
  })

  test("metin: değiştirmede 'kullan' / 'uygulanır', eklemede 'ekle' / 'eklenir'", () => {
    const noProcure = { ...base, canPurchase: false, product: product("IN_STOCK", 1), stockPart: null }
    const replace = by(getirbakimSourceOptions({ ...noProcure, replacing: true }))
    expect(replace.order.title).toBe("GetirBakım ürünü olarak kullan")
    expect(replace.own_stock.note).toBe("Stok kartı yok — stok düşülmeden uygulanır")
    const add = by(getirbakimSourceOptions(noProcure))
    expect(add.order.title).toBe("GetirBakım ürünü olarak ekle")
    expect(add.own_stock.note).toBe("Stok kartı yok — stok düşülmeden eklenir")
    // Teklifte (iş emri yok) de aynı ayrım.
    const quoteReplace = by(getirbakimSourceOptions({ ...noProcure, hasOrder: false, replacing: true }))
    expect(quoteReplace.order.title).toBe("GetirBakım ürünü olarak kullan")
  })

  test("eklemede (varsayılan) üç seçenek de kalır", () => {
    const options = getirbakimSourceOptions({ ...base, product: product("IN_STOCK", 1), stockPart: card(2) })
    expect(options.map((o) => o.choice)).toEqual(["own_stock", "order", "other_supplier"])
  })

  test("kendi stoğum + stok kartı: modalın stok onayına gider", () => {
    const part = card(3)
    expect(getirbakimReplacementStep("own_stock", product("IN_STOCK", 1), part)).toEqual({ kind: "confirm_stock", part })
  })

  test("kendi stoğum, kart yok: yalnız metin, kimlik serbest (GetirBakım bağı ve fiyatı yok)", () => {
    const step = getirbakimReplacementStep("own_stock", product("UNAVAILABLE"), null)
    expect(step?.kind).toBe("fill")
    if (step?.kind !== "fill") return
    expect(step.choice).toBe("own_stock")
    expect(step.fill.identity.kind).toBe("manual")
    expect(step.fill.identity.getirbakimProductId).toBeNull()
    expect(step.fill.identity.partId).toBeNull()
    expect(step.fill.unitPriceKurus).toBeNull()
    expect(step.fill.name).toBe("Fren Balatası")
  })

  test("sipariş: GetirBakım kimliği, seçim kaleme taşınır", () => {
    const step = getirbakimReplacementStep("order", product("IN_STOCK", 1), card(2))
    expect(step?.kind).toBe("fill")
    if (step?.kind !== "fill") return
    expect(step.choice).toBe("order")
    expect(step.fill.identity.kind).toBe("getirbakim")
    expect(step.fill.identity.getirbakimProductId).toBe("g1")
    expect(step.fill.identity.partId).toBeNull()
  })

  test("başka tedarikçi değiştirmede desteklenmez", () => {
    expect(getirbakimReplacementStep("other_supplier", product("IN_STOCK", 1), null)).toBeNull()
  })
})
