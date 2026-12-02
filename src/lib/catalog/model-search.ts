import { partSearchIncludes } from "@/lib/tr-search"

export function buildModelQuery(params: { brandId: number; q?: string; limit?: number }) {
  const q = (params.q ?? "").trim()
  const take = Math.min(Math.max(params.limit ?? 100, 1), 200)
  const where: { brandId: number; name?: { contains: string; mode: "insensitive" } } = {
    brandId: params.brandId,
  }
  if (q) where.name = { contains: q, mode: "insensitive" }
  return { where, select: { id: true as const, name: true as const }, take, orderBy: { name: "asc" as const } }
}

/** Markanın model satırlarını tek okumada çekerken üst sınır (#1308). */
export const MODEL_SCAN_CAP = 2000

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
