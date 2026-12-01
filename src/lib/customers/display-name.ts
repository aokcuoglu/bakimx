import type { CustomerType } from "@prisma/client"

/**
 * `Customer.fullName` değeri. Bireyselde ad doluysa ad/soyaddan türetilir —
 * düzenleme formu eski `fullName`'i geri gönderdiği için ona öncelik vermek
 * ad/soyad değişince tam adı bayat bırakıyordu (#1269). `fullName` yalnız ad
 * boşken (eski, yalnız tam ad taşıyan kayıtlar) kullanılır.
 */
export function buildCustomerName(data: {
  type: CustomerType
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
  companyName?: string | null
}): string {
  if (data.type === "corporate") return (data.companyName || "").trim()
  const clean = (value?: string | null) => (value || "").replace(/\s+/g, " ").trim()
  const first = clean(data.firstName)
  const last = clean(data.lastName)
  const full = clean(data.fullName)
  // Ad doluysa ad+soyaddan türet. Ad boşsa (eski kayıt: yalnız soyad + tam ad)
  // gönderilen tam ad korunur; o da yoksa soyada düşülür.
  if (first) return [first, last].filter(Boolean).join(" ")
  return full || last
}
