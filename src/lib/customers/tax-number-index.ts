import { isUniqueConstraintError } from "@/lib/prisma-errors"

/**
 * Müşteri vergi numarasının DB'deki tekil dizini (#1251).
 *
 * `("workshopId", regexp_replace("taxNumber", '[^0-9]', '', 'g'))` üzerinde
 * kısmi UNIQUE ifade dizini; koşulu `isMeaningfulNumber` ile birebir (en az 10
 * hane, tümü aynı rakam değil). Prisma şemasında görünmez, ham SQL ile kurulur
 * (migration 20261201115644). Kullanıcıya dönen mesaj `duplicate-tax-number.ts`
 * içindedir.
 *
 * Saf modül — prisma import etmez; istemci bileşenlerinin de içe aldığı
 * `merge.ts` buradan okur.
 */

/** DB'deki ham tekil dizin — Prisma şemasında görünmez (bkz. schema.prisma). */
export const CUSTOMER_TAX_NUMBER_UNIQUE_INDEX = "Customer_workshopId_taxNumberDigits_key"

/**
 * Sürücü adaptörü dizin ifadesini Postgres'in `Key (...)` ayrıntısından
 * virgülle bölerek alan listesine koyar; ifadenin ilk parçası budur. Hata
 * metninde dizin adı olmasa da (ör. adaptör değişirse) bu parça eşleşir.
 */
const TAX_NUMBER_INDEX_EXPRESSION_FRAGMENT = 'regexp_replace("taxNumber"'

/**
 * Hata, vergi numarası tekil dizininin ihlali mi? Kontrol ile yazım arasında
 * başka bir istek aynı numarayı kaydettiğinde oluşur. Hem dizin adı (hata
 * metni / klasik `meta.target`) hem de adaptörün çıkardığı ifade parçası aranır.
 */
export function isTaxNumberUniqueViolation(error: unknown): boolean {
  return (
    isUniqueConstraintError(error, CUSTOMER_TAX_NUMBER_UNIQUE_INDEX) ||
    isUniqueConstraintError(error, TAX_NUMBER_INDEX_EXPRESSION_FRAGMENT)
  )
}
