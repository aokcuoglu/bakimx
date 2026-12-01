import type { CustomerType } from "@prisma/client"

/**
 * `Customer.fullName` değeri. Bireyselde ad/soyad doluysa onlardan türetilir —
 * düzenleme formu eski `fullName`'i geri gönderdiği için ona öncelik vermek
 * ad/soyad değişince tam adı bayat bırakıyordu (#1269). `fullName` yalnız ad
 * ve soyadın ikisi de boşken (eski, yalnız tam ad taşıyan kayıtlar) kullanılır.
 */
export function buildCustomerName(data: {
  type: CustomerType
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
  companyName?: string | null
}): string {
  if (data.type === "corporate") return (data.companyName || "").trim()
  const first = (data.firstName || "").trim()
  const last = (data.lastName || "").trim()
  const composed = [first, last].filter(Boolean).join(" ")
  return composed || (data.fullName || "").trim()
}
