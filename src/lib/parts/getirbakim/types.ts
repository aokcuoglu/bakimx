/**
 * GetirBakım partner API'sinin BakımX tarafındaki karşılığı (BAK-183).
 *
 * GetirBakım tek ticari/stok/sevkiyat katmanıdır; BakımX B2B ön yüzüdür ve
 * katalogu KOPYALAMAZ — burada tanımlı olan yalnız okunan alanların şeklidir.
 * Alan adları GetirBakım `app/api/partner/v1/*` sözleşmesiyle birebirdir;
 * sözleşme değişirse tek düzeltilecek yer {@link parseGetirbakimProduct}.
 */

/** Ürünün tedarik durumu — GetirBakım `CatalogAvailability` ile aynı. */
export type GetirbakimAvailability = "IN_STOCK" | "SUPPLYABLE" | "UNAVAILABLE"

/**
 * Araca uyum seviyesi (sözleşme 1.3, getirbakim#1093).
 *   - `guaranteed`: tam araç tipi (`exactFitment.status === "CONFIRMED"`) doğrulanmış.
 *   - `likely`    : model düzeyinde uyum (tedarikçi açıklamasından); tip doğrulanmamış.
 *   - `unknown`   : araç istenmedi ya da uyum bilgisi yok.
 * 1.3 öncesi yanıtlarda alan yoktur; `exactFitment`'tan türetilir.
 */
export type GetirbakimFitmentLevel = "guaranteed" | "likely" | "unknown"

export type GetirbakimContractVersion = "1.1" | "1.2" | "1.3"

export interface GetirbakimProduct {
  contractVersion: GetirbakimContractVersion | null
  sourceProductId: string
  id: string
  partNo: string
  manufacturerPartNumber: { value: string; normalized: string } | null
  name: string
  brandName: string
  categoryName: string | null
  oemNumbers: string[]
  references: { type: "OEM"; value: string; normalized: string; brand: string | null }[]
  exactFitment: {
    requestedVehicleTypeId: number | null
    status: "CONFIRMED" | "NOT_CONFIRMED" | "NOT_REQUESTED"
    matchedVehicleTypeIds: number[]
  }
  /** Ayrıştırıcı her zaman doldurur; `exactFitment` ile çelişemez (bkz. parseFitmentLevel). */
  fitmentLevel: GetirbakimFitmentLevel
  imageUrl: string | null
  /** GetirBakım vitrin fiyatı — KDV hariç, kuruş. Fiyatsız üründe null. */
  listPriceKurus: number | null
  /** Atölyenin ALIŞ fiyatı — KDV hariç, kuruş. Yüzeyde gösterilen budur. */
  b2bPriceKurus: number | null
  /** `listPriceKurus` → `b2bPriceKurus` arasındaki oran (bps; 1500 = %15). */
  discountBps: number
  /** `b2bPriceKurus` üzerine uygulanacak KDV oranı (bps; 2000 = %20). */
  vatRateBps: number
  currency: string
  stockQty: number
  availability: GetirbakimAvailability
  /**
   * Stok/fiyatın GetirBakım'da en son tazelendiği an (ISO-8601) ya da null.
   *
   * YÜZEYDE GÖSTERİLMESİ ZORUNLU (BAK-183): bu veri GetirBakım'ın tedarikçi
   * sync aralığı kadar bayattır ve "anlık stok" VAAT EDİLMEZ. Alanı gizlemek,
   * atölyeye tutamayacağımız bir söz vermek olur.
   */
  lastSyncedAt: string | null
}

export interface GetirbakimSearchInput {
  /** Serbest metin sorgusu. */
  q?: string | null
  /** OEM/parça kodu — verildiğinde tam eşleşme aranır, `q` yok sayılır. */
  oem?: string | null
  limit?: number | null
  /** Exact catalog vehicle id; OEM/reference matches never substitute for this. */
  vehicleTypeId?: number | null
}

export type GetirbakimOfferAvailability = "IN_STOCK" | "SUPPLYABLE" | "UNKNOWN"

export interface GetirbakimOffer {
  selectedOfferId: string
  supplierDisplayName: string
  informationalPriceKurus: number | null
  currency: string
  vatRateBps: number
  availability: GetirbakimOfferAvailability
  stockQty: number | null
  lastSyncedAt: string | null
}

export interface GetirbakimExactProduct {
  sourceProductId: string
  brandName: string
  manufacturerPartNumber: { value: string; normalized: string }
  /**
   * Partner iskontosu (bps), GetirBakım'ın ürün düzeyinde verdiği gibi (#760). Yalnız
   * GÖSTERİLİR: bağlayıcı fiyat (`order-quotes` → `unitNetKurus`) iskontoyu GetirBakım
   * tarafında zaten içerir; BakımX bu oranla hiçbir fiyat hesaplamaz.
   */
  discountBps: number
  offers: GetirbakimOffer[]
}

export type GetirbakimExactOfferResult =
  | { status: "matched"; products: GetirbakimExactProduct[] }
  | { status: "no_match" }

export type GetirbakimOfferLookupStatus = "matched" | "no_offers" | "no_match"

export function classifyExactProducts(products: GetirbakimExactProduct[]): GetirbakimOfferLookupStatus {
  if (products.length === 0) return "no_match"
  return products.some((product) => product.offers.length > 0) ? "matched" : "no_offers"
}

export interface GetirbakimSearchOutcome {
  products: GetirbakimProduct[]
  /** Yanıt alındı mı. Boş ama başarılı arama `ok: true`'dur. */
  ok: boolean
}

export type GetirbakimProviderName = "mock" | "http"

/**
 * `workshopId` (#1205): fiyatın hesaplanacağı atölye — oturumun AKTİF atölyesi,
 * yalnız sunucu kapısından gelir. `GetirbakimSearchInput`a BİLEREK konmadı: o
 * tip istemci modülüyle paylaşılır, kimlik istek verisinden ifade edilemesin.
 */
export interface GetirbakimProvider {
  readonly name: GetirbakimProviderName
  /**
   * Sonuç döndürür ya da BOŞ liste. Sağlayıcı HATA FIRLATMAZ: GetirBakım
   * BakımX'in çalışması için zorunlu değil, ek bir kaynak. Dış servis düştüğünde
   * atölyenin parça arama akışı da düşmemeli — bkz. http sağlayıcısındaki düşüş.
   */
  search(input: GetirbakimSearchInput, workshopId: string): Promise<GetirbakimProduct[]>
  /**
   * `search` ile aynı sorgu, ama sonucun ALINIP ALINAMADIĞINI da söyler (#739). Fırlatmaz.
   * `ok: false` (zaman aşımı, ağ/HTTP hatası, geçersiz yanıt) "ürün yok" anlamına gelmez;
   * önbelleğe yazılmamalı.
   */
  searchOutcome(input: GetirbakimSearchInput, workshopId: string): Promise<GetirbakimSearchOutcome>
  /** Exact parça numarası sorgusu. Upstream hatasında fırlatır; route bunu ayırır. */
  findOffersByPartNo(partNo: string, workshopId: string): Promise<GetirbakimExactOfferResult>
}

/** Sunucuda kırpılan sonuç sayısı — istemci daha büyüğünü isteyemez. */
export const GETIRBAKIM_DEFAULT_LIMIT = 10
export const GETIRBAKIM_MAX_LIMIT = 25
/**
 * İş emri satır içi aramasında istenen GetirBakım satırı (#755) — vitrin arama
 * kutusu hissi için BakımX'in 8'inden geniş, üst sınırın altında. Sözleşme 1.3
 * araç verilince uyanları önce döndürür; kırpma uyanları kesmez.
 */
export const GETIRBAKIM_SUGGESTION_LIMIT = 20

/** Satır içi aramayla aynı eşik: 2 karakterden kısa sorgu dışarı çıkmaz. */
export const GETIRBAKIM_MIN_SEARCH_LEN = 2
export const GETIRBAKIM_MAX_VEHICLE_TYPE_ID = 2_147_483_647

export function parseGetirbakimVehicleTypeId(raw: string | null): number | null | undefined {
  if (raw == null) return null
  if (!/^[1-9]\d*$/.test(raw)) return undefined
  const value = Number(raw)
  return Number.isSafeInteger(value) && value <= GETIRBAKIM_MAX_VEHICLE_TYPE_ID ? value : undefined
}

export function clampGetirbakimLimit(limit: number | null | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) return GETIRBAKIM_DEFAULT_LIMIT
  return Math.min(Math.floor(limit), GETIRBAKIM_MAX_LIMIT)
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null
}

function asInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null
}

export function normalizePartNo(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "")
}

export function parseGetirbakimOffer(raw: unknown): GetirbakimOffer | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const supplierDisplayName = asString(row.supplierDisplayName)
  const selectedOfferId = asString(row.selectedOfferId)
  if (!supplierDisplayName || !selectedOfferId) return null
  const availability = row.availability
  return {
    selectedOfferId,
    supplierDisplayName,
    informationalPriceKurus: asInt(row.informationalPriceKurus),
    currency: asString(row.currency) ?? "TRY",
    vatRateBps: asInt(row.vatRateBps) ?? 2000,
    availability:
      availability === "IN_STOCK" || availability === "SUPPLYABLE" ? availability : "UNKNOWN",
    stockQty: row.stockQty == null ? null : Math.max(asInt(row.stockQty) ?? 0, 0),
    lastSyncedAt: asString(row.lastSyncedAt),
  }
}

export function parseGetirbakimExactProduct(raw: unknown): GetirbakimExactProduct | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const sourceProductId = asString(row.sourceProductId)
  const number = row.manufacturerPartNumber
  if (!sourceProductId || !number || typeof number !== "object") return null
  const numberRow = number as Record<string, unknown>
  const value = asString(numberRow.value)
  const normalized = asString(numberRow.normalized)
  if (!value || !normalized) return null
  const offers = Array.isArray(row.offers)
    ? row.offers.map(parseGetirbakimOffer).filter((offer): offer is GetirbakimOffer => offer !== null)
    : []
  return {
    sourceProductId,
    brandName: asString(row.brandName) ?? "",
    manufacturerPartNumber: { value, normalized },
    discountBps: Math.max(0, asInt(row.discountBps) ?? 0),
    offers,
  }
}

/**
 * `fitmentLevel` ayrıştırması — dış değere `exactFitment`'tan fazla güvenilmez:
 *   - `guaranteed` YALNIZ doğrulanmış `CONFIRMED` ile (istenen kimlik eşleşen
 *     kimlikler içinde). `CONFIRMED` ise alan yok/başka olsa da `guaranteed`.
 *   - `likely` yalnız bir araç istendiyse ve tam uyum doğrulanmadıysa.
 *   - Geri kalan her şey `unknown` (alan yok = 1.2 yanıtı dahil).
 */
export function parseFitmentLevel(
  raw: unknown,
  status: GetirbakimProduct["exactFitment"]["status"],
  requestedVehicleTypeId: number | null,
): GetirbakimFitmentLevel {
  if (status === "CONFIRMED") return "guaranteed"
  if (raw === "likely" && requestedVehicleTypeId != null) return "likely"
  return "unknown"
}

function asContractVersion(value: unknown): GetirbakimContractVersion | null {
  return value === "1.1" || value === "1.2" || value === "1.3" ? value : null
}

function asAvailability(value: unknown): GetirbakimAvailability {
  return value === "IN_STOCK" || value === "SUPPLYABLE" ? value : "UNAVAILABLE"
}

/**
 * Dış gövdeyi DTO'ya çevirir; zorunlu alanı eksik olan satır `null` döner ve
 * çağıran tarafından atılır.
 *
 * Dış servisin gövdesine GÜVENİLMEZ: `id`/`name` gibi alanlar doğrulanmadan
 * yüzeye taşınırsa, sözleşme değiştiğinde hata arama ekranında `undefined`
 * olarak görünür. Burada düşürmek, orada bozuk satır göstermekten iyidir.
 */
export function parseGetirbakimProduct(raw: unknown): GetirbakimProduct | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>

  const id = asString(row.id)
  const name = asString(row.name)
  if (!id || !name) return null

  const oemNumbers = Array.isArray(row.oemNumbers)
    ? row.oemNumbers.filter((code): code is string => typeof code === "string")
    : []

  const sourceProductId = asString(row.sourceProductId) ?? id
  const identity = row.manufacturerPartNumber && typeof row.manufacturerPartNumber === "object"
    ? row.manufacturerPartNumber as Record<string, unknown>
    : null
  const manufacturerPartNumber = identity && asString(identity.value) && asString(identity.normalized)
    ? { value: asString(identity.value)!, normalized: asString(identity.normalized)! }
    : null
  const references = Array.isArray(row.references)
    ? row.references.flatMap((value) => {
        if (!value || typeof value !== "object") return []
        const reference = value as Record<string, unknown>
        const rawValue = asString(reference.value)
        const normalized = asString(reference.normalized)
        return reference.type === "OEM" && rawValue && normalized
          ? [{ type: "OEM" as const, value: rawValue, normalized, brand: asString(reference.brand) }]
          : []
      })
    : []
  const rawFitment = row.exactFitment && typeof row.exactFitment === "object"
    ? row.exactFitment as Record<string, unknown>
    : null
  const requestedVehicleTypeId = rawFitment ? asInt(rawFitment.requestedVehicleTypeId) : null
  const matchedVehicleTypeIds = rawFitment && Array.isArray(rawFitment.matchedVehicleTypeIds)
    ? rawFitment.matchedVehicleTypeIds.map(asInt).filter((id): id is number => id != null && id > 0)
    : []
  const status = rawFitment?.status === "CONFIRMED" && requestedVehicleTypeId != null &&
      matchedVehicleTypeIds.includes(requestedVehicleTypeId)
    ? "CONFIRMED"
    : rawFitment?.status === "NOT_CONFIRMED" && requestedVehicleTypeId != null
      ? "NOT_CONFIRMED"
      : "NOT_REQUESTED"

  return {
    contractVersion: asContractVersion(row.contractVersion),
    sourceProductId,
    id,
    partNo: asString(row.partNo) ?? "",
    manufacturerPartNumber,
    name,
    brandName: asString(row.brandName) ?? "",
    categoryName: asString(row.categoryName),
    oemNumbers,
    references,
    exactFitment: { requestedVehicleTypeId, status, matchedVehicleTypeIds },
    fitmentLevel: parseFitmentLevel(row.fitmentLevel, status, requestedVehicleTypeId),
    imageUrl: asString(row.imageUrl),
    listPriceKurus: asInt(row.listPriceKurus),
    b2bPriceKurus: asInt(row.b2bPriceKurus),
    discountBps: asInt(row.discountBps) ?? 0,
    vatRateBps: asInt(row.vatRateBps) ?? 2000,
    currency: asString(row.currency) ?? "TRY",
    stockQty: Math.max(asInt(row.stockQty) ?? 0, 0),
    availability: asAvailability(row.availability),
    lastSyncedAt: asString(row.lastSyncedAt),
  }
}
