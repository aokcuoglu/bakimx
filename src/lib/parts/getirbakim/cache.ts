import type { GetirbakimProduct } from "./types"

/**
 * Kısa ömürlü sonuç belleği (BAK-183).
 *
 * NEDEN VAR: atölye arama kutusunda yazarken aynı sorgu birden çok kez sunucuya
 * düşüyor (satır içi tamamlama + parça seçici aynı terimi sorabiliyor). Cache
 * olmadan her tuş vuruşu GetirBakım'a bir dış çağrı olurdu.
 *
 * NEDEN KISA: TTL bilinçli olarak dakikalar değil SANİYELER. Bu bir katalog
 * kopyası DEĞİL — stok ve fiyat GetirBakım'da anlık değişebilir; uzun TTL,
 * atölyeye artık geçerli olmayan bir fiyat göstermek demektir. Katalog
 * kopyalanmaz kararının (BAK-182) teknik karşılığı budur.
 *
 * ANAHTAR ATÖLYEYE ÖZEL (#1205): GetirBakım fiyatı atölye başına verir
 * (`X-Partner-Customer-Id`). Anahtarda atölye olmasaydı B atölyesi, A'nın
 * iskontolu fiyatını TTL boyunca görürdü — kiracılar arası fiyat sızıntısı.
 * Atölye kimliği bu yüzden anahtarın İLK parçasıdır.
 */

export const GETIRBAKIM_CACHE_TTL_MS = 60_000

/** Bellek sınırı: tek bir atölyenin tarama yapıp süreç belleğini şişirmemesi için. */
export const GETIRBAKIM_CACHE_MAX_ENTRIES = 200

/**
 * Atölye başına sınır (#1347): genel sınır tek başına, çok sorgu atan bir atölyenin
 * (ya da bir tarama betiğinin) diğer atölyelerin sıcak girişlerini atmasına izin
 * verirdi. Atölye kendi en eski girişini atar; 4 atölye genel sınırı doldurur.
 * Boyut O(n) taranır, n ≤ 200 olduğundan ölçülebilir maliyet yok.
 */
export const GETIRBAKIM_CACHE_MAX_ENTRIES_PER_WORKSHOP = 50

interface CacheEntry {
  expiresAt: number
  products: GetirbakimProduct[]
}

const store = new Map<string, CacheEntry>()

export function getirbakimCacheKey(input: {
  workshopId: string
  q?: string | null
  oem?: string | null
  limit: number
  vehicleTypeId?: number | null
}): string {
  const oem = input.oem?.trim().toUpperCase() ?? ""
  const q = input.q?.trim().toLocaleLowerCase("tr") ?? ""
  return `${input.workshopId}|${oem}|${q}|${input.limit}|${input.vehicleTypeId ?? ""}`
}

/** Anahtarın ilk parçası atölye kimliğidir (`getirbakimCacheKey`). */
function cacheKeyWorkshop(key: string): string {
  const end = key.indexOf("|")
  return end === -1 ? key : key.slice(0, end)
}

export function readGetirbakimCache(
  key: string,
  now: number = Date.now(),
): GetirbakimProduct[] | null {
  const entry = store.get(key)
  if (!entry) return null
  if (entry.expiresAt <= now) {
    store.delete(key)
    return null
  }
  return entry.products
}

export function writeGetirbakimCache(
  key: string,
  products: GetirbakimProduct[],
  now: number = Date.now(),
): void {
  // Önce atölyenin kendi payı: en eski girişi atılır (Map ekleme sırasını korur).
  if (!store.has(key)) {
    const owner = cacheKeyWorkshop(key)
    const own = [...store.keys()].filter((k) => cacheKeyWorkshop(k) === owner)
    if (own.length >= GETIRBAKIM_CACHE_MAX_ENTRIES_PER_WORKSHOP) store.delete(own[0])
  }
  // Sonra genel sınır.
  if (store.size >= GETIRBAKIM_CACHE_MAX_ENTRIES && !store.has(key)) {
    const oldest = store.keys().next()
    if (!oldest.done) store.delete(oldest.value)
  }
  store.set(key, { expiresAt: now + GETIRBAKIM_CACHE_TTL_MS, products })
}

/** Yalnız test içindir. */
export function resetGetirbakimCache(): void {
  store.clear()
}
