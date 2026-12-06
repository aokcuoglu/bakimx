import type { Prisma } from "@prisma/client"

/**
 * Kasa listelerinin sıralaması. Zaman damgası tek başına deterministik değil:
 * aynı anlı satırlar istekten isteğe yer değiştirir, sayfalama ve dışa aktarma
 * sınırı (#1476) hangi satırı keseceğini şaşırır. `id` ikinci anahtardır (#1480).
 */
export const COLLECTION_LIST_ORDER = [
  { paymentDate: "desc" },
  { id: "desc" },
] satisfies Prisma.CollectionPaymentOrderByWithRelationInput[]

export const OPEN_RECEIVABLE_ORDER = [
  { createdAt: "desc" },
  { id: "desc" },
] satisfies Prisma.ServiceOrderOrderByWithRelationInput[]
