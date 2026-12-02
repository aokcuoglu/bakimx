import type { BakimxLineItemFields } from "@/lib/parts/bakimx-item"
import type { GetirbakimLineItemFields } from "@/lib/parts/getirbakim-item"
import { computeStockDelta } from "@/lib/parts/stock-delta"

/**
 * "Kalemi düzenle" modalında arama önerisiyle kalemin parçasını YERİNDE
 * değiştirme kuralları (#1339). Sunucu kapısı `updateOrderItemAction`; burada
 * yalnız saf kurallar durur ki DB'siz test edilebilsin.
 *
 * Kararlar (issue #1339, ürün sahibi):
 *  - Yalnız parça kaleminin kimliği değişir; işçilik/dış işçilik aranmaz.
 *  - Dış alım kalemi (source=purchase ya da bağlı bir dış tedarik satırı)
 *    değiştirilemez: alış faturası/fotoğrafı/tedarikçisi o parçaya aittir.
 *  - Teknisyenin tamamladığı kalem değiştirilebilir; `completedAt` korunur.
 *  - Stok kartı değişirse eski kartın miktarı iade edilir, yeni kart aynı
 *    transaction'da ayrılır; yetersiz stokta tümü geri alınır.
 */

/** Değiştirmede kabul edilen kaynaklar — `purchase` bilerek yok. */
export const REPLACEMENT_SOURCES = ["manual", "catalog", "bakimx", "getirbakim"] as const
export type ReplacementSource = (typeof REPLACEMENT_SOURCES)[number]

export const PURCHASE_REPLACE_ERROR = "Dış alım kalemi başka parçayla değiştirilemez; silip yeniden ekleyin"
export const NON_PART_REPLACE_ERROR = "Yalnız parça kaleminin parçası değiştirilebilir"
export const MULTI_IDENTITY_ERROR = "Bir kalem yalnız tek bir parça kaynağına bağlanabilir"
export const SOURCE_MISMATCH_ERROR = "Parça kaynağı seçilen parçayla uyuşmuyor"

export interface ReplaceGuardItem {
  type: string
  source: string | null
  hasExternalProcurement: boolean
}

export type ReplaceDecision = { ok: true } | { ok: false; reason: string }

/** Kalemin kimliği arama önerisiyle değiştirilebilir mi? */
export function canReplaceItemIdentity(item: ReplaceGuardItem): ReplaceDecision {
  if (item.type !== "part") return { ok: false, reason: NON_PART_REPLACE_ERROR }
  if (item.source === "purchase" || item.hasExternalProcurement) {
    return { ok: false, reason: PURCHASE_REPLACE_ERROR }
  }
  return { ok: true }
}

export interface ReplacementIdentity {
  partId: string | null
  bakimxProductId: string | null
  getirbakimProductId: string | null
  tecdocArticleId: number | null
}

/**
 * Yeni kimlik en çok BİR kaynağa bağlanır (stok kartı, TecDoc parçası, BakımX
 * ya da GetirBakım) ve kaynak etiketi bağla uyuşur: BakımX/GetirBakım rozetli
 * ama ürünsüz, ya da stok kartlı ama "katalog" rozetli satır yazılmaz. Hata
 * metni ya da `null` döner.
 */
export function replacementIdentityError(source: ReplacementSource, identity: ReplacementIdentity): string | null {
  const linked = [
    identity.partId,
    identity.bakimxProductId,
    identity.getirbakimProductId,
    identity.tecdocArticleId,
  ].filter((v) => v != null).length
  if (linked > 1) return MULTI_IDENTITY_ERROR
  const expected: ReplacementSource | null =
    identity.bakimxProductId != null
      ? "bakimx"
      : identity.getirbakimProductId != null
        ? "getirbakim"
        : identity.tecdocArticleId != null
          ? "catalog"
          : identity.partId != null
            ? "manual"
            : null
  // Bağsız kimlik yalnız serbest ("manual") olabilir: katalog rozetli ama
  // TecDoc parçasız satır, BakımX/GetirBakım rozetli ama ürünsüz satır kadar yanıltır.
  if (expected ? source !== expected : source !== "manual") {
    return SOURCE_MISMATCH_ERROR
  }
  return null
}

export interface StockMove {
  direction: "reserve" | "return"
  partId: string
  amount: number
}

/**
 * Kalemin stok kartı bağı ve miktarı değişince yapılacak stok hareketleri.
 * Aynı kart → yalnız miktar farkı; farklı kart → önce eski kartın tüm miktarı
 * iade, sonra yeni kartın tüm miktarı ayrılır. İade önce gelir: ayırma
 * yetersiz stokla patlarsa transaction ikisini birlikte geri alır.
 */
export function replacementStockMoves(input: {
  oldPartId: string | null
  newPartId: string | null
  oldQty: number
  newQty: number
}): StockMove[] {
  const { oldPartId, newPartId, oldQty, newQty } = input
  if (oldPartId && oldPartId === newPartId) {
    const delta = computeStockDelta(oldQty, newQty)
    return delta.direction === "none" ? [] : [{ direction: delta.direction, partId: oldPartId, amount: delta.amount }]
  }
  const moves: StockMove[] = []
  if (oldPartId && oldQty > 0) moves.push({ direction: "return", partId: oldPartId, amount: oldQty })
  if (newPartId && newQty > 0) moves.push({ direction: "reserve", partId: newPartId, amount: newQty })
  return moves
}

export type ReplacementCatalogFields = BakimxLineItemFields | GetirbakimLineItemFields

export interface ReplacementPatch {
  name?: string
  sku?: string | null
  unit?: string | null
  brand?: string | null
  category?: string | null
  unitPrice?: number | null
  categoryId: number | null
  tecdocArticleId: number | null
  partId: string | null
  bakimxProductId: string | null
  getirbakimProductId: string | null
  purchasePriceKurus: number | null
  source: ReplacementSource
  totalPrice: null
}

/**
 * Parça değişiminde kaleme yazılacak kimlik alanları — ekleme ile aynı kurallar
 * (`addOrderItemAction`): BakımX/GetirBakım kaleminde ad/kod/marka/kategori/birim
 * ve alış fiyatı ÜRÜNDEN gelir; stok bağı ve TecDoc düğümü boştur. Serbest/stok/
 * katalog seçiminde metin alanları istemcinin gönderdiği haliyle ayrıca yazılır.
 *
 * Satış fiyatı: kullanıcının gönderdiği `unitPrice` HER ZAMAN korunur. Ürünün
 * ön-doldurduğu fiyat (BakımX'te alış maliyeti) yalnız istemci fiyat
 * göndermediyse yazılır — aksi hâlde kullanıcının geri yazdığı satış fiyatı
 * sessizce maliyete inerdi (#1339 inceleme bulgusu).
 */
export function replacementItemPatch(input: {
  source: ReplacementSource
  partId: string | null
  catalogFields: ReplacementCatalogFields | null
  sentUnitPrice: number | undefined
  categoryId: number | null | undefined
  tecdocArticleId: number | null | undefined
}): ReplacementPatch {
  const { catalogFields } = input
  const patch: ReplacementPatch = {
    categoryId: catalogFields ? null : input.categoryId ?? null,
    tecdocArticleId: catalogFields ? null : input.tecdocArticleId ?? null,
    partId: catalogFields ? null : input.partId,
    bakimxProductId: catalogFields?.source === "bakimx" ? catalogFields.bakimxProductId : null,
    getirbakimProductId: catalogFields?.source === "getirbakim" ? catalogFields.getirbakimProductId : null,
    purchasePriceKurus: catalogFields?.purchasePriceKurus ?? null,
    source: catalogFields ? catalogFields.source : input.source,
    totalPrice: null,
  }
  if (catalogFields) {
    patch.name = catalogFields.name
    patch.sku = catalogFields.sku
    patch.unit = catalogFields.unit
    patch.brand = catalogFields.brand
    patch.category = catalogFields.category
    if (input.sentUnitPrice === undefined && catalogFields.unitPrice != null) {
      patch.unitPrice = catalogFields.unitPrice
    }
  }
  return patch
}
