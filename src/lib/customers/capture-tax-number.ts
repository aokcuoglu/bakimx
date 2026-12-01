import { isMeaningfulNumber } from "@/lib/customers/duplicates"
import type { ExistingCustomer } from "@/lib/customers/duplicate-phone"
import {
  findCustomersByTaxNumber,
  normalizeTaxNumber,
  type RawQueryDb,
} from "@/lib/customers/duplicate-tax-number"

/**
 * Ruhsat okuma onayında (smart-capture) vergi numarası mükerrer kontrolü (#1249).
 *
 * Müşteri formları aynı vergi numarasıyla ikinci kaydı #1238'den beri engelliyor;
 * ruhsat onayı ise müşteriyi kendisi açtığı ya da boş vergi numarasını
 * doldurduğu için aynı kontrolü burada yapar. Ruhsattan okunan müşteri tipi
 * belli olmadığından kontrol tipten bağımsızdır: numara başka bir müşterideyse
 * yeni müşteri açılmaz, mevcut kayda da yazılmaz.
 *
 * Numarayı taşıyan en eski müşteri ya da `null`. Anlamlı olmayan numara
 * (boş, 10 haneden kısa, 0000000000 gibi yer tutucu) için veritabanına gidilmez.
 */
export async function findTaxNumberOwner(
  db: RawQueryDb,
  workshopId: string,
  taxNumber: string | null | undefined,
  excludeId?: string,
): Promise<ExistingCustomer | null> {
  const digits = normalizeTaxNumber(taxNumber)
  if (!isMeaningfulNumber(digits)) return null
  const matches = await findCustomersByTaxNumber(db, workshopId, digits, excludeId)
  return matches[0] ?? null
}

/** Yeni müşteri açılmadı, araç vergi numarasının sahibine bağlandı. */
export function taxNumberOwnerReusedWarning(owner: ExistingCustomer): string {
  return `Ruhsattaki vergi numarası “${owner.label}” adlı müşteride kayıtlı; araç bu müşteriye bağlandı, yeni müşteri açılmadı.`
}

/** Mevcut müşterinin boş vergi numarası, başka müşteride kayıtlı olduğu için doldurulmadı. */
export function taxNumberBackfillSkippedWarning(owner: ExistingCustomer): string {
  return `Ruhsattaki vergi numarası “${owner.label}” adlı müşteride kayıtlı olduğu için bu müşteriye eklenmedi.`
}
