import { Prisma } from "@prisma/client"
import { isMeaningfulNumber } from "@/lib/customers/duplicates"
import type { DuplicateKind, ExistingCustomer } from "@/lib/customers/duplicate-phone"
import { displayCustomerName } from "@/lib/search/unified-results"

/**
 * Kurumsal müşteride aynı vergi numarasıyla ikinci kayıt açılamaz (#1238).
 *
 * Telefon eşleşmesi bir uyarıdır (aile, filo şoförü aynı numarayı paylaşabilir);
 * vergi numarası ise bir firmayı tekil olarak tanımlar, bu yüzden engel KESİNDİR:
 * `ALLOW_DUPLICATE_PHONE_FIELD` gibi bir onay alanı yoktur. Kontrol yalnız
 * kaydedilecek kayıt kurumsalsa yapılır; eşleşme her tipteki müşteriye bakar.
 *
 * Saklanan biçim değişmez: eşleştirme iki uçta da rakamlara indirgenmiş
 * değerle yapılır ("123 456 7890" ↔ "1234567890"). DB seviyesinde
 * `(workshopId, taxNumber)` tekillik kuralı yok — mevcut kopyalar #1237 ile
 * birleştirilmeden eklenirse migration düşer.
 */

export function normalizeTaxNumber(value: string | null | undefined): string {
  return (value || "").replace(/\D/g, "")
}

export type TaxNumberCheckInput = {
  type: string | null | undefined
  taxNumber: string | null | undefined
  /** Güncellemede kaydın mevcut hali; oluşturmada verilmez. */
  previous?: { type: string | null | undefined; taxNumber: string | null | undefined }
}

/**
 * Kontrol edilecek vergi numarası (rakamlar) ya da kontrol gerekmiyorsa `null`.
 * Yer tutucu numaralar (0000000000) ve 10 haneden kısa değerler aranmaz.
 * Güncellemede numara ve tip değişmediyse kontrol atlanır: geçmişten kalan
 * bir kopya, birleştirilene kadar düzenlenebilir kalır.
 */
export function shouldCheckTaxNumber({ type, taxNumber, previous }: TaxNumberCheckInput): string | null {
  if (type !== "corporate") return null
  const digits = normalizeTaxNumber(taxNumber)
  if (!isMeaningfulNumber(digits)) return null
  if (!previous) return digits
  if (previous.type !== "corporate") return digits
  return normalizeTaxNumber(previous.taxNumber) === digits ? null : digits
}

/** `$queryRaw` taşıyan herhangi bir istemci (PrismaClient ya da transaction). */
export type RawQueryDb = {
  $queryRaw<T = unknown>(query: Prisma.Sql): PromiseLike<T>
}

type TaxMatchRow = {
  id: string
  type: string
  firstName: string | null
  lastName: string | null
  fullName: string | null
  companyName: string | null
  phone: string
}

/**
 * Atölyede bu vergi numarasını (rakamlara indirgenmiş) taşıyan müşteriler, en
 * eskisi önce. Sorgu `workshopId`e sabitlidir; tüm değerler bind parametresidir.
 * `excludeId` düzenlenen kaydın kendisiyle çakışmasını önler.
 */
export async function findCustomersByTaxNumber(
  db: RawQueryDb,
  workshopId: string,
  digits: string,
  excludeId?: string,
): Promise<ExistingCustomer[]> {
  if (!digits) return []
  const exclude = excludeId ? Prisma.sql`AND id <> ${excludeId}` : Prisma.empty
  const rows = await db.$queryRaw<TaxMatchRow[]>(Prisma.sql`
    SELECT id, type::text AS type, "firstName", "lastName", "fullName", "companyName", phone
    FROM "Customer"
    WHERE "workshopId" = ${workshopId}
      AND "taxNumber" IS NOT NULL
      AND regexp_replace("taxNumber", '[^0-9]', '', 'g') = ${digits}
      ${exclude}
    ORDER BY "createdAt" ASC
    LIMIT 5
  `)
  return rows.map((row) => ({ id: row.id, label: displayCustomerName(row) }))
}

export type DuplicateTaxNumberBlock = {
  error: string
  duplicateKind: Extract<DuplicateKind, "taxNumber">
  existingCustomers: ExistingCustomer[]
  existingCustomer: ExistingCustomer
}

export function duplicateTaxNumberBlock(existing: ExistingCustomer[]): DuplicateTaxNumberBlock {
  const owners =
    existing.length === 1
      ? `zaten “${existing[0].label}” adlı müşteride kayıtlı`
      : `zaten şu müşterilerde kayıtlı: ${existing.map((c) => `“${c.label}”`).join(", ")}`
  return {
    error: `Bu vergi numarası ${owners}. Aynı vergi numarasıyla ikinci müşteri açılamaz.`,
    duplicateKind: "taxNumber",
    existingCustomers: existing,
    existingCustomer: existing[0],
  }
}
