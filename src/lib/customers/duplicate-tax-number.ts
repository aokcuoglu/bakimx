import { Prisma } from "@prisma/client"
import { isMeaningfulNumber } from "@/lib/customers/duplicates"
import type { DuplicateKind, ExistingCustomer } from "@/lib/customers/duplicate-phone"
import { displayCustomerName } from "@/lib/search/unified-results"

/**
 * Atölyede aynı vergi numarasıyla ikinci müşteri açılamaz (#1238, #1251).
 *
 * Telefon eşleşmesi bir uyarıdır (aile, filo şoförü aynı numarayı paylaşabilir);
 * vergi numarası ise bir kişiyi/firmayı tekil olarak tanımlar, bu yüzden engel
 * KESİNDİR: `ALLOW_DUPLICATE_PHONE_FIELD` gibi bir onay alanı yoktur. Kural
 * müşteri tipinden bağımsızdır — bireysel ve kurumsal kayıt aynı havuzdadır.
 *
 * Saklanan biçim değişmez: eşleştirme iki uçta da rakamlara indirgenmiş
 * değerle yapılır ("123 456 7890" ↔ "1234567890"). Uygulama kontrolü kullanıcıya
 * dostça mesajı verir; eşzamanlı iki kaydın ikisinin de geçmesini DB'deki kısmi
 * tekil ifade dizini engeller (bkz. `tax-number-index.ts`, migration
 * 20261201115644). Dizinin koşulu `isMeaningfulNumber` ile birebirdir;
 * `tax-number-index.test.ts` ikisini karşılaştırır.
 */

/** Yarış kaybedildi ama numaranın sahibi okunamadı (ör. o kayıt da silindi). */
export const TAX_NUMBER_RACE_ERROR =
  "Bu vergi numarası başka bir müşteride kayıtlı. Sayfayı yenileyip tekrar deneyin."

export function normalizeTaxNumber(value: string | null | undefined): string {
  return (value || "").replace(/\D/g, "")
}

export type TaxNumberCheckInput = {
  taxNumber: string | null | undefined
  /** Güncellemede kayıttaki mevcut numara; oluşturmada verilmez. */
  previousTaxNumber?: string | null
}

/**
 * Kontrol edilecek vergi numarası (rakamlar) ya da kontrol gerekmiyorsa `null`.
 * Yer tutucu numaralar (0000000000) ve 10 haneden kısa değerler aranmaz.
 * Güncellemede numara değişmediyse kontrol atlanır: kayıt zaten bu numarayı
 * taşıyor ve DB dizini başka bir kopyaya izin vermiyor.
 */
export function shouldCheckTaxNumber({ taxNumber, previousTaxNumber }: TaxNumberCheckInput): string | null {
  const digits = normalizeTaxNumber(taxNumber)
  if (!isMeaningfulNumber(digits)) return null
  if (previousTaxNumber === undefined) return digits
  return normalizeTaxNumber(previousTaxNumber) === digits ? null : digits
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

/**
 * Tekil dizin ihlalinden sonra kullanıcıya dönecek engel: numaranın sahibi
 * yeniden okunur ve #1238'in mesajı verilir; sahip bulunamazsa genel yarış
 * mesajı. Ham Prisma metni hiçbir durumda kullanıcıya gitmez.
 */
export async function taxNumberViolationBlock(
  db: RawQueryDb,
  workshopId: string,
  taxNumber: string | null | undefined,
  excludeId?: string,
): Promise<DuplicateTaxNumberBlock | { error: string }> {
  const owners = await findCustomersByTaxNumber(db, workshopId, normalizeTaxNumber(taxNumber), excludeId)
  return owners.length > 0 ? duplicateTaxNumberBlock(owners) : { error: TAX_NUMBER_RACE_ERROR }
}
