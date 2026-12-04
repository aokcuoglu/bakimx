import type { Prisma } from "@prisma/client"
import { FOLD_FROM, FOLD_TO, normalizePartSearchTerm } from "@/lib/tr-search"

/** Liste `limit` ile kesildiyse "ilk N model" ipucu metni, aksi halde null (#1342). */
export function modelHintText(hasMore: boolean, count: number, limit: number): string | null {
  return hasMore && count > 0 ? `İlk ${limit} model gösteriliyor. Daraltmak için yazın.` : null
}

/** Atölye model aramasında tek yanıtta dönen en çok model (#1342). */
export const WORKSHOP_MODEL_LIMIT = 100

/** Model aramasında yazmayı bıraktıktan sonra beklenen süre (#1308). */
export const MODEL_SEARCH_DEBOUNCE_MS = 250

/**
 * `VehicleModel.searchKey` katlama tablosu (#1343): `tr-search` tablosu + büyük
 * harfli karşılıkları + `İ`/`I` (ASCII `I` de açık: tr_TR ctype'ta `lower('I')` = `ı`). Migration'daki `vehicle_model_fold` bu iki dizeyi
 * birebir taşır (model-search.test.ts karşılaştırır). Büyük harfler ayrı yazılır
 * çünkü SQL `lower()` veritabanı locale'ine bağlıdır; `translate` `lower`dan önce
 * koşar. Anahtarı `vehicle_models_set_search_key` tetikleyicisi her yazımda doldurur.
 */
const upperPairs = [...FOLD_FROM].flatMap((ch, i) => (ch === "ı" ? [] : [[ch.toUpperCase(), FOLD_TO[i]] as const]))
export const MODEL_FOLD_FROM = FOLD_FROM + upperPairs.map(([from]) => from).join("") + "İI"
export const MODEL_FOLD_TO = FOLD_TO + upperPairs.map(([, to]) => to).join("") + "ii"

/** Sorguyu `searchKey` ile aynı katlamaya indirir (boş = süzme yok). */
export function modelSearchKey(q: string | undefined): string {
  return q ? normalizePartSearchTerm(q) : ""
}

/**
 * Markanın modellerini veritabanında arayan Prisma argümanları (#1343). Anahtar
 * yalnız [a-z0-9] taşıdığından `contains` (LIKE) joker karakteri içeremez. `limit + 1`
 * satır okunur: fazlası `hasMore`u bildirir, tarama sınırı yoktur.
 */
export function brandModelSearchArgs(brandId: number, q: string | undefined, limit: number) {
  const key = modelSearchKey(q)
  const where: Prisma.VehicleModelWhereInput = key ? { brandId, searchKey: { contains: key } } : { brandId }
  return {
    where,
    select: { id: true as const, name: true as const },
    orderBy: [{ name: "asc" as const }, { id: "asc" as const }],
    take: limit + 1,
  }
}

/** `brandModelSearchArgs` ile okunan satırları yanıt şekline çevirir. */
export function sliceModels(rows: { id: number; name: string }[], limit: number) {
  return { models: rows.slice(0, limit), hasMore: rows.length > limit }
}
