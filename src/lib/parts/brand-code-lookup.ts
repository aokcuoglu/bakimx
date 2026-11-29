import { normalizePartSearchTerm } from "@/lib/tr-search"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import { normalizePartNo, type StockPartLite } from "@/lib/parts/suggestions"

/**
 * Marka → Stok kodu araması (#1148) — SAF çekirdek. Ağ ve Prisma bilmez; sunucu
 * sorguları `brand-code-queries.ts`te, istemci `part-add-form.tsx`te.
 *
 * Üç kaynak ve öncelikleri (aynı kod birden çok yerde varsa kazanan): atölyenin
 * kendi stok kartı > BakımX kataloğu > TecDoc önbelleği. Stok kartı kazanır çünkü
 * tek o, kalemi `partId` ile bağlayıp stok düşer; BakımX ikinci çünkü atölyeye
 * fiyat verir; TecDoc yalnız tanımlayıcıdır (ad/görsel).
 *
 * Maliyet sızıntısı yoktur: BakımX tarafı mevcut public DTO'dur
 * (`BakimxProductSummary`, iç maliyet alanı içermez); TecDoc satırı zaten global
 * katalog verisidir.
 */

export type PartLookupSource = "stock" | "bakimx" | "catalog"

/** Marka açılır listesinin tek öğesi. */
export interface PartBrandOption {
  /** Gösterilen ad (ilk görülen yazım korunur). */
  name: string
  sources: PartLookupSource[]
  bakimxBrandId?: string
  tecdocSupplierId?: number
}

/** TecDoc önbelleğindeki bir parça — `ArticleSearchResult`'ın kod aramasına yeten kısmı. */
export interface CatalogLookupArticle {
  tecdocArticleId: number
  articleNo: string
  productName: string
  supplierName: string
  supplierId: number | null
  imageUrl: string | null
  categoryId: number
}

/** Stok kartı sonucu: `StockPartLite` + (olmayan) görsel — stok kartının görseli yok. */
export type StockLookupPart = StockPartLite

export type PartCodeLookupResult =
  | { source: "stock"; part: StockLookupPart }
  | { source: "bakimx"; product: BakimxProductSummary }
  | { source: "catalog"; article: CatalogLookupArticle }

/** Marka karşılaştırma anahtarı: büyük/küçük harf, aksan ve ayraç duyarsız. */
export function brandKey(name: string): string {
  return normalizePartSearchTerm(name)
}

/**
 * Kaynaklardan gelen marka adlarını tek listede birleştirir: "Bosch" ile "BOSCH"
 * tek satırdır, hangi kaynaklarda göründüğü `sources`ta toplanır. Sıra: alfabetik
 * (tr). Boş adlar atılır.
 */
export function mergeBrandOptions(
  groups: Array<{ source: PartLookupSource; brands: Array<{ name: string; bakimxBrandId?: string; tecdocSupplierId?: number | null }> }>,
): PartBrandOption[] {
  const byKey = new Map<string, PartBrandOption>()
  for (const group of groups) {
    for (const brand of group.brands) {
      const name = brand.name.trim()
      const key = brandKey(name)
      if (!key) continue
      const existing = byKey.get(key)
      const option = existing ?? { name, sources: [] as PartLookupSource[] }
      if (!option.sources.includes(group.source)) option.sources.push(group.source)
      if (brand.bakimxBrandId && !option.bakimxBrandId) option.bakimxBrandId = brand.bakimxBrandId
      if (brand.tecdocSupplierId != null && option.tecdocSupplierId == null) option.tecdocSupplierId = brand.tecdocSupplierId
      if (!existing) byKey.set(key, option)
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"))
}

/** Aramaya girecek en kısa kod — "12" gibi girdiler birebir eşleşme sayılmaz. */
export const CODE_LOOKUP_MIN_LEN = 3

const SOURCE_PRIORITY: Record<PartLookupSource, number> = { stock: 0, bakimx: 1, catalog: 2 }

function numbersOf(result: PartCodeLookupResult): string[] {
  if (result.source === "stock") return [result.part.sku ?? "", result.part.oemNo ?? ""]
  if (result.source === "bakimx") return [result.product.sku, ...result.product.oemNumbers]
  return [result.article.articleNo]
}

function brandOf(result: PartCodeLookupResult): string {
  if (result.source === "stock") return result.part.brand ?? ""
  if (result.source === "bakimx") return result.product.brandName
  return result.article.supplierName
}

/**
 * Aday sonuçlardan marka + kod BİREBİR eşleşen kazananı seçer. Alt-dize eşleşmesi
 * YOK: yanlış parçanın adı/görseli forma dolarsa usta yanlış kalemi ekler
 * (purchase-match.ts ile aynı gerekçe). Kod ayraç/harf-durumu duyarsız karşılaştırılır
 * ("C 27 125" == "c27125"); marka da katlanmış karşılaştırılır.
 */
export function pickCodeMatch(
  brand: string,
  code: string,
  candidates: PartCodeLookupResult[],
): PartCodeLookupResult | null {
  const wantedCode = normalizePartNo(code)
  const wantedBrand = brandKey(brand)
  if (wantedCode.length < CODE_LOOKUP_MIN_LEN || !wantedBrand) return null
  const matches = candidates.filter(
    (candidate) =>
      brandKey(brandOf(candidate)) === wantedBrand &&
      numbersOf(candidate).some((no) => normalizePartNo(no) === wantedCode),
  )
  if (matches.length === 0) return null
  return [...matches].sort((a, b) => SOURCE_PRIORITY[a.source] - SOURCE_PRIORITY[b.source])[0]
}

/** Formun gösterdiği sonuç görünümü — kaynağa göre değişen alanları düzleştirir. */
export interface LookupView {
  source: PartLookupSource
  name: string
  brand: string
  sku: string
  imageUrl: string | null
  unit: string
  /** Satış fiyatı ön-doldurması (kuruş); yoksa null. Maliyet alanı DEĞİL. */
  unitPriceKurus: number | null
  /** Yalnız stok kartında dolu. */
  stockQty: number | null
}

export function lookupView(result: PartCodeLookupResult): LookupView {
  if (result.source === "stock") {
    const { part } = result
    return {
      source: "stock",
      name: part.name,
      brand: part.brand ?? "",
      sku: part.sku ?? part.oemNo ?? "",
      imageUrl: null,
      unit: part.unit,
      unitPriceKurus: part.salePrice,
      stockQty: part.stockQty,
    }
  }
  if (result.source === "bakimx") {
    const { product } = result
    return {
      source: "bakimx",
      name: product.name,
      brand: product.brandName,
      sku: product.sku,
      imageUrl: product.imageUrl,
      unit: product.unit,
      unitPriceKurus: product.displayPriceKurus,
      stockQty: null,
    }
  }
  const { article } = result
  return {
    source: "catalog",
    name: article.productName,
    brand: article.supplierName,
    sku: article.articleNo,
    imageUrl: article.imageUrl,
    unit: "adet",
    unitPriceKurus: null,
    stockQty: null,
  }
}
