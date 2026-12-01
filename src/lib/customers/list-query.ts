import { CustomerSource, CustomerTag, CustomerType, type Prisma } from "@prisma/client"
import { customerNameKeyWhere } from "@/lib/customers/name-search"

/** Müşteri listesi sayfa boyutu (#1250). */
export const CUSTOMER_LIST_PAGE_SIZE = 25

export type CustomerListFilters = {
  q: string
  type: CustomerType | ""
  tag: CustomerTag | ""
  source: CustomerSource | ""
}

/** Next `searchParams` değeri; tekrarlanan anahtar (`?q=a&q=b`) dizi gelir, ilki alınır. */
export type SearchParamValue = string | string[] | undefined

export function firstParam(raw: SearchParamValue): string {
  return ((Array.isArray(raw) ? raw[0] : raw) ?? "").trim()
}

function pickEnum<T extends string>(values: Record<string, T>, raw: SearchParamValue): T | "" {
  const value = firstParam(raw)
  return Object.values(values).find((v) => v === value) ?? ""
}

/**
 * `?q=&type=&tag=&source=` ham girdisini doğrular. Enum dışı değerler düşer:
 * Prisma'ya bilinmeyen bir enum değeri gitseydi sayfa hata verirdi.
 */
export function parseCustomerListFilters(sp: {
  q?: SearchParamValue
  type?: SearchParamValue
  tag?: SearchParamValue
  source?: SearchParamValue
}): CustomerListFilters {
  return {
    q: firstParam(sp.q),
    type: pickEnum(CustomerType, sp.type),
    tag: pickEnum(CustomerTag, sp.tag),
    source: pickEnum(CustomerSource, sp.source),
  }
}

/** Ad, telefon, e-posta, plaka ve katlanmış ad anahtarı ("abcoto" → "ABC OTO"). */
function buildCustomerSearchWhere(q: string): Prisma.CustomerWhereInput {
  const contains = { contains: q, mode: "insensitive" as const }
  const nameKey = customerNameKeyWhere(q)
  return {
    OR: [
      ...(nameKey ? [nameKey] : []),
      { firstName: contains },
      { lastName: contains },
      { fullName: contains },
      { companyName: contains },
      { contactName: contains },
      { phone: { contains: q } },
      { phone2: { contains: q } },
      { email: contains },
      { vehicles: { some: { plate: contains } } },
    ],
  }
}

/**
 * Listenin, sayımın ve KPI'ların paylaştığı süzgeç. Atölye her zaman üst
 * düzeydedir; filtre parçaları AND'le birleşir.
 */
export function buildCustomerListWhere(
  workshopId: string,
  filters: CustomerListFilters
): Prisma.CustomerWhereInput {
  const parts: Prisma.CustomerWhereInput[] = []
  if (filters.q) parts.push(buildCustomerSearchWhere(filters.q))
  if (filters.type) parts.push({ type: filters.type })
  if (filters.tag) parts.push({ tag: filters.tag })
  if (filters.source) parts.push({ source: filters.source })
  return { workshopId, AND: parts }
}

/** Kararlı sıra: aynı `createdAt` iki sayfaya bölünmesin. */
export const CUSTOMER_LIST_ORDER_BY = [
  { createdAt: "desc" },
  { id: "desc" },
] satisfies Prisma.CustomerOrderByWithRelationInput[]
