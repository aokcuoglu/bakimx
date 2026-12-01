import type { CustomerType } from "@prisma/client"

/**
 * `Customer.fullName` değeri. Bireyselde ad doluysa ad/soyaddan türetilir —
 * düzenleme formu eski `fullName`'i geri gönderdiği için ona öncelik vermek
 * ad/soyad değişince tam adı bayat bırakıyordu (#1269). `fullName` yalnız ad
 * boşken (eski, yalnız tam ad taşıyan kayıtlar) kullanılır.
 */
const clean = (value?: string | null) => (value || "").replace(/\s+/g, " ").trim()

/** Bireysel `lastName` olarak saklanacak değer (iç boşluklar sadeleşir). */
export function normalizeLastName(lastName?: string | null): string | null {
  return clean(lastName) || null
}

/**
 * Bireysel `firstName` olarak saklanacak değer. Ad boşsa eski, yalnız tam ad
 * taşıyan kayıtlar için tam addan türetilir: soyad doluysa tam adın sonundaki
 * soyad atılır (aksi halde soyad ikinci kayıtta tam adda çiftlenir); tam ad
 * soyadla bitmiyorsa ad boş kalır (tam adı `buildCustomerName` korur).
 */
export function fallbackFirstName(data: {
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
}): string | null {
  const first = clean(data.firstName)
  if (first) return first
  const last = clean(data.lastName)
  const full = clean(data.fullName)
  if (!last) return full || null
  const suffix = ` ${last}`.toLocaleLowerCase("tr-TR")
  if (full.toLocaleLowerCase("tr-TR").endsWith(suffix)) {
    return full.slice(0, full.length - suffix.length).trim() || null
  }
  return null
}

export function buildCustomerName(data: {
  type: CustomerType
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
  companyName?: string | null
}): string {
  if (data.type === "corporate") return (data.companyName || "").trim()
  const first = clean(data.firstName)
  const last = clean(data.lastName)
  const full = clean(data.fullName)
  // Ad doluysa ad+soyaddan türet. Ad boşsa (eski kayıt: yalnız soyad + tam ad)
  // gönderilen tam ad korunur; o da yoksa soyada düşülür.
  if (first) return [first, last].filter(Boolean).join(" ")
  return full || last
}
