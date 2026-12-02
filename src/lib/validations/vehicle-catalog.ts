import { z } from "zod"

/** Model aramasında sorgu metninin en uzun hâli (#1308). */
export const MODEL_SEARCH_MAX_QUERY = 80
/** Tek yanıtta dönen en çok model (#1308). */
export const MODEL_SEARCH_MAX_LIMIT = 200

const digits = z.string().regex(/^\d+$/)

export const adminModelSearchQuerySchema = z.object({
  brandId: digits.transform(Number).refine((n) => Number.isSafeInteger(n) && n > 0),
  q: z
    .string()
    .trim()
    .max(MODEL_SEARCH_MAX_QUERY)
    .optional()
    .transform((v) => (v ? v : undefined)),
  limit: digits
    .transform(Number)
    .refine((n) => Number.isInteger(n) && n >= 1 && n <= MODEL_SEARCH_MAX_LIMIT)
    .optional()
    .transform((v) => v ?? MODEL_SEARCH_MAX_LIMIT),
})

export function parseAdminModelSearchQuery(searchParams: URLSearchParams) {
  return adminModelSearchQuerySchema.safeParse({
    brandId: searchParams.get("brandId") ?? undefined,
    q: searchParams.get("q") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
  })
}
