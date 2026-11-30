import type { ArticleSearchResult } from "@/lib/tecdoc/catalog"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import type { StockPartLite } from "@/lib/parts/suggestions"
import { bakimxLineItemFields } from "@/lib/parts/bakimx-item"
import { getirbakimLineItemFields } from "@/lib/parts/getirbakim-item"
import { lookupView, type PartCodeLookupResult } from "@/lib/parts/brand-code-lookup"
import { ORDER_ITEM_UNITS, type OrderItemUnit } from "@/lib/orders/quantity"

/**
 * Parça ekle formunun (#1148) SAF çekirdeği: bir arama sonucu forma nasıl dolar,
 * form değerleri kaleme nasıl dönüşür. Bileşen (`part-add-form.tsx`) yalnız
 * durumu ve görünümü taşır; kimlik/stok kuralları burada ve testlidir.
 *
 * Kimlik (`PartIdentity`) formda görünmeyen, seçimin kaleme taşıdığı bağdır.
 * Değişmez kurallar:
 *  - `partId` YALNIZ "Stoktan" kaynağında ve YALNIZ stok kartından gelen seçimde
 *    kaleme gider; sunucu bunu stok düşümüne çevirir (reserveStockInTx).
 *  - "Dışarıdan alındı" kalemi ASLA `partId` / `bakimxProductId` /
 *    `getirbakimProductId` taşımaz (parça atölye stoğundan çıkmadı; BakımX
 *    kalemi sayılmamalı — bkz. purchase-match.ts). Katalog bağı olarak yalnız
 *    `tecdocArticleId` (+ kategori) yazılır.
 *  - Maliyet alanları çıktıda yalnız BakımX/GetirBakım ürününün atölyeye açık
 *    ALIŞ fiyatıdır (public DTO); tedarikçi maliyeti/marjı bu katmana girmez.
 */
export type PartIdentityKind = "manual" | "stock" | "catalog" | "bakimx" | "getirbakim"

export interface PartIdentity {
  kind: PartIdentityKind
  partId: string | null
  bakimxProductId: string | null
  getirbakimProductId: string | null
  tecdocArticleId: number | null
  category: string | null
  categoryId: number | null
  /** BakımX / GetirBakım alış fiyatı (kuruş) — kaleme anlık görüntü olarak yazılır. */
  purchasePriceKurus: number | null
}

export const MANUAL_IDENTITY: PartIdentity = {
  kind: "manual",
  partId: null,
  bakimxProductId: null,
  getirbakimProductId: null,
  tecdocArticleId: null,
  category: null,
  categoryId: null,
  purchasePriceKurus: null,
}

/** Bir seçim/arama sonucunun forma yazdığı her şey. */
export interface PartFill {
  name: string
  brand: string
  sku: string
  unit: OrderItemUnit
  /** Satış fiyatı ön-doldurması (kuruş); yoksa null (alan olduğu gibi kalır). */
  unitPriceKurus: number | null
  imageUrl: string | null
  /** Yalnız stok kartı seçiminde dolu. */
  stockQty: number | null
  identity: PartIdentity
}

/**
 * #157 — Stoktan eklenen KENDİ stok kartı araç kataloğunda yer almaz; yanlış araca
 * takılırsa sahada maliyeti yüksek, bu yüzden Ekle'den önce onay istenir. Manuel,
 * katalog ve BakımX/GetirBakım kalemlerinde (zaten araç/ürün kaydına bağlı ya da
 * kullanıcının kendi yazdığı satır) ve dış alımda onay yok.
 */
export function needsStockFitConfirm(source: "stock" | "purchase", identity: PartIdentity): boolean {
  return source === "stock" && identity.kind === "stock"
}

/**
 * BakımX/GetirBakım kaleminde ad/marka/kategori sunucuda ürün kaydından yazılır
 * (kullanıcı metni yok sayılır) — form adı salt-okunur gösterir ki satır sunucunun
 * saklayacağıyla aynı olsun.
 */
export function isCatalogNameLocked(source: "stock" | "purchase", identity: PartIdentity): boolean {
  return source === "stock" && (identity.kind === "bakimx" || identity.kind === "getirbakim")
}

/** Bilinmeyen birimi `adet`e düşürür — form birimi sabit listeden seçer. */
export function toOrderItemUnit(unit: string | null | undefined): OrderItemUnit {
  const found = ORDER_ITEM_UNITS.find((candidate) => candidate === unit)
  return found ?? "adet"
}

export function fillFromStock(p: StockPartLite): PartFill {
  return {
    name: p.name,
    brand: p.brand ?? "",
    sku: p.sku ?? p.oemNo ?? "",
    unit: toOrderItemUnit(p.unit),
    unitPriceKurus: p.salePrice,
    imageUrl: null,
    stockQty: p.stockQty,
    identity: { ...MANUAL_IDENTITY, kind: "stock", partId: p.id },
  }
}

export function fillFromCatalogArticle(a: ArticleSearchResult): PartFill {
  return {
    name: a.productName,
    brand: a.supplierName || "",
    sku: a.articleNo,
    unit: "adet",
    unitPriceKurus: null,
    imageUrl: a.imageUrl ?? null,
    stockQty: null,
    identity: {
      ...MANUAL_IDENTITY,
      kind: "catalog",
      tecdocArticleId: a.tecdocArticleId,
      category: a.categoryName || null,
      categoryId: a.categoryId || null,
    },
  }
}

export function fillFromBakimx(p: BakimxProductSummary): PartFill {
  const f = bakimxLineItemFields(p)
  return {
    name: f.name,
    brand: f.brand ?? "",
    sku: f.sku,
    unit: toOrderItemUnit(f.unit),
    unitPriceKurus: f.unitPrice,
    imageUrl: p.imageUrl,
    stockQty: null,
    identity: {
      ...MANUAL_IDENTITY,
      kind: "bakimx",
      bakimxProductId: f.bakimxProductId,
      category: f.category,
      purchasePriceKurus: f.purchasePriceKurus,
    },
  }
}

export function fillFromGetirbakim(p: GetirbakimProduct): PartFill {
  const f = getirbakimLineItemFields(p)
  return {
    name: f.name,
    brand: f.brand ?? "",
    sku: f.sku,
    unit: toOrderItemUnit(f.unit),
    unitPriceKurus: f.unitPrice,
    imageUrl: p.imageUrl,
    stockQty: null,
    identity: {
      ...MANUAL_IDENTITY,
      kind: "getirbakim",
      getirbakimProductId: f.getirbakimProductId,
      category: f.category,
      purchasePriceKurus: f.purchasePriceKurus,
    },
  }
}

/**
 * GetirBakım ürününün YALNIZ metni (#1149): ad/marka/kod/görsel forma yazılır ama
 * kimlik MANUEL kalır — "Kendi stoğumdan" (stok kartı yok) ve "Başka tedarikçiden
 * aldım" yollarında kalem GetirBakım kalemi DEĞİLDİR (`getirbakimProductId` yok,
 * alış fiyatı yazılmaz), o yüzden GetirBakım fiyatı da satış fiyatına
 * ön-doldurulmaz.
 */
export function fillFromGetirbakimText(p: GetirbakimProduct): PartFill {
  const f = getirbakimLineItemFields(p)
  return {
    name: f.name,
    brand: f.brand ?? "",
    sku: f.sku,
    unit: "adet",
    unitPriceKurus: null,
    imageUrl: p.imageUrl,
    stockQty: null,
    identity: MANUAL_IDENTITY,
  }
}

/** Marka + Stok kodu birebir eşleşmesi → form dolgusu. */
export function fillFromLookup(result: PartCodeLookupResult): PartFill {
  if (result.source === "stock") return fillFromStock(result.part)
  if (result.source === "bakimx") return fillFromBakimx(result.product)
  const view = lookupView(result)
  return {
    name: view.name,
    brand: view.brand,
    sku: view.sku,
    unit: "adet",
    unitPriceKurus: null,
    imageUrl: view.imageUrl,
    stockQty: null,
    identity: {
      ...MANUAL_IDENTITY,
      kind: "catalog",
      tecdocArticleId: result.article.tecdocArticleId,
      category: null,
      categoryId: result.article.categoryId || null,
    },
  }
}

/** İş emri kalemi taslağı — grid `emptyDraft` üzerine bindirir. */
export interface PartLineDraft {
  source: "manual" | "catalog" | "bakimx" | "getirbakim"
  name: string
  sku: string | null
  brand: string | null
  unit: OrderItemUnit
  quantity: number
  /** Kuruş; null = fiyat girilmedi. */
  unitPrice: number | null
  category: string | null
  categoryId: number | null
  tecdocArticleId?: number
  bakimxProductId?: string
  getirbakimProductId?: string
  purchasePriceKurus?: number | null
  __partId?: string
}

export interface PartLineInput {
  name: string
  sku: string
  brand: string
  unit: OrderItemUnit
  quantity: number
  unitPriceKurus: number | null
}

/**
 * "Stoktan" kaynağının kalem taslağı. Kimlik seçimden gelir; kimlik yoksa serbest
 * (manuel) kalemdir — katalogda olmayan parça yine eklenebilir.
 */
export function stockLineDraft(input: PartLineInput, identity: PartIdentity): PartLineDraft {
  const base = {
    name: input.name.trim(),
    sku: input.sku.trim() || null,
    brand: input.brand.trim() || null,
    unit: input.unit,
    quantity: input.quantity,
    unitPrice: input.unitPriceKurus,
    category: identity.category,
    categoryId: identity.categoryId,
  }
  switch (identity.kind) {
    case "stock":
      return { ...base, source: "manual", ...(identity.partId ? { __partId: identity.partId } : {}) }
    case "catalog":
      return {
        ...base,
        source: "catalog",
        ...(identity.tecdocArticleId != null ? { tecdocArticleId: identity.tecdocArticleId } : {}),
      }
    case "bakimx":
      return {
        ...base,
        source: "bakimx",
        ...(identity.bakimxProductId ? { bakimxProductId: identity.bakimxProductId } : {}),
        purchasePriceKurus: identity.purchasePriceKurus,
      }
    case "getirbakim":
      return {
        ...base,
        source: "getirbakim",
        ...(identity.getirbakimProductId ? { getirbakimProductId: identity.getirbakimProductId } : {}),
        purchasePriceKurus: identity.purchasePriceKurus,
      }
    case "manual":
      return { ...base, source: "manual", category: null, categoryId: null }
  }
}

export interface PurchaseFormInput extends PartLineInput {
  orderId: string
  purchasePriceKurus: number
  supplierName: string
  supplierId: string
  /** dd.MM.yyyy — sunucu `trDateToDate` ile çözer; boşsa bugün. */
  purchasedAt: string
  purchasedById: string
  file: File | null
}

/**
 * "Dışarıdan alındı" gönderimi (`POST /api/orders/purchases`). Kimlik YALNIZ
 * katalog bağını taşır; stok/BakımX/GetirBakım seçimi ad/marka/kod metnini
 * doldurmuş olsa da kimlik alanları buraya hiç yazılmaz (bkz. dosya başlığı).
 */
export function buildPurchaseFormData(input: PurchaseFormInput, identity: PartIdentity): FormData {
  const fd = new FormData()
  fd.set("serviceOrderId", input.orderId)
  fd.set("name", input.name.trim())
  fd.set("sku", input.sku.trim())
  fd.set("brand", input.brand.trim())
  fd.set("quantity", String(input.quantity))
  fd.set("purchasePriceKurus", String(input.purchasePriceKurus))
  if (input.unitPriceKurus != null) fd.set("unitPrice", String(input.unitPriceKurus))
  fd.set("supplierName", input.supplierName.trim())
  if (input.supplierId) fd.set("supplierId", input.supplierId)
  if (input.purchasedAt) fd.set("purchasedAt", input.purchasedAt)
  if (input.purchasedById) fd.set("purchasedById", input.purchasedById)
  if (identity.kind === "catalog" && identity.tecdocArticleId != null) {
    fd.set("tecdocArticleId", String(identity.tecdocArticleId))
    if (identity.category) fd.set("category", identity.category)
    if (identity.categoryId != null) fd.set("categoryId", String(identity.categoryId))
  }
  if (input.file) fd.set("file", input.file)
  return fd
}
