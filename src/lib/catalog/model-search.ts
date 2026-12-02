import { partSearchIncludes } from "@/lib/tr-search"

/** Liste `limit` ile kesildiyse "ilk N model" ipucu metni, aksi halde null (#1342). */
export function modelHintText(hasMore: boolean, count: number, limit: number): string | null {
  return hasMore && count > 0 ? `İlk ${limit} model gösteriliyor. Daraltmak için yazın.` : null
}

/** Markanın model satırlarını tek okumada çekerken üst sınır (#1308). */
export const MODEL_SCAN_CAP = 2000

/** Atölye model aramasında tek yanıtta dönen en çok model (#1342). */
export const WORKSHOP_MODEL_LIMIT = 100

/** Model aramasında yazmayı bıraktıktan sonra beklenen süre (#1308). */
export const MODEL_SEARCH_DEBOUNCE_MS = 250

/** Markanın model satırlarını tek okumada çeken Prisma argümanları (atölye + admin rotaları). */
export function brandModelScanArgs(brandId: number) {
  return {
    where: { brandId },
    select: { id: true as const, name: true as const },
    orderBy: { name: "asc" as const },
    take: MODEL_SCAN_CAP,
  }
}

/**
 * Bellekte Türkçe/aksan duyarsız model araması (#1308). SQL ILIKE ş/ç/é'yi
 * katlayamaz; marka başına yüzlerce satır olduğundan süzme uygulamada yapılır.
 */
export function searchModels(
  models: { id: number; name: string }[],
  q: string | undefined,
  limit: number,
): { models: { id: number; name: string }[]; hasMore: boolean } {
  const matched = q ? models.filter((m) => partSearchIncludes(m.name, q)) : models
  return { models: matched.slice(0, limit), hasMore: matched.length > limit }
}
