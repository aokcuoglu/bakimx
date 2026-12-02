import type { Customer, Prisma } from "@prisma/client"
import { isMeaningfulNumber } from "@/lib/customers/duplicates"
import type { ExistingCustomer } from "@/lib/customers/duplicate-phone"
import {
  findCustomersByTaxNumber,
  normalizeTaxNumber,
  type RawQueryDb,
} from "@/lib/customers/duplicate-tax-number"
import { isTaxNumberUniqueViolation } from "@/lib/customers/tax-number-index"
import type { CustomerTaxIdentity } from "@/lib/ocr/customer-tax-identity"
import { normalizePhone } from "@/lib/format"
import { displayCustomerName } from "@/lib/search/unified-results"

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

/**
 * Ruhsat onayının müşteri çözümlemesinde kullandığı istemci yüzeyi — route'ta
 * transaction istemcisi (`tx`) verilir, testte sahte nesne.
 */
export type CaptureCustomerDb = RawQueryDb & {
  customer: {
    findFirst(args: { where: { workshopId: string; phone?: string; id?: string } }): PromiseLike<Customer | null>
    create(args: { data: Prisma.CustomerUncheckedCreateInput }): PromiseLike<Customer>
    update(args: { where: { id: string }; data: Prisma.CustomerUncheckedUpdateInput }): PromiseLike<Customer>
  }
}

export type CaptureCustomerMatch = "vehicleOwner" | "phone" | "taxNumber" | "created"

export type ResolveCaptureCustomerInput = {
  /** Oturumdan gelen atölye; istek gövdesinden ASLA alınmaz. */
  workshopId: string
  phone: string
  ownerName: string
  ownerSurname: string
  taxIdentity: CustomerTaxIdentity
  /** Plaka/şase ile bulunan aracın mevcut sahibi (atölyeye sabitli sorgudan). */
  vehicleOwner: Customer | null
}

export type ResolveCaptureCustomerResult = {
  customer: Customer
  customerCreated: boolean
  matchedBy: CaptureCustomerMatch
  warnings: string[]
}

/**
 * Ruhsat onayında aracın bağlanacağı müşteri:
 * 1. aracın mevcut sahibi telefonla eşleşiyorsa o,
 * 2. atölyede bu telefonla kayıtlı müşteri,
 * 3. ruhsattaki vergi numarasının sahibi — aracın mevcut sahibi numarayı
 *    taşıyorsa o (araç eski bir kopyaya taşınmaz), yoksa en eski sahip,
 * 4. hiçbiri yoksa yeni müşteri.
 */
export async function resolveCaptureCustomer(
  db: CaptureCustomerDb,
  input: ResolveCaptureCustomerInput,
): Promise<ResolveCaptureCustomerResult> {
  const { workshopId, phone, ownerName, ownerSurname, taxIdentity, vehicleOwner } = input

  if (vehicleOwner && normalizePhone(vehicleOwner.phone) === phone) {
    return { customer: vehicleOwner, customerCreated: false, matchedBy: "vehicleOwner", warnings: [] }
  }

  const byPhone = await db.customer.findFirst({ where: { workshopId, phone } })
  if (byPhone) {
    return { customer: byPhone, customerCreated: false, matchedBy: "phone", warnings: [] }
  }

  const digits = normalizeTaxNumber(taxIdentity.taxNumber)
  if (isMeaningfulNumber(digits)) {
    if (vehicleOwner && normalizeTaxNumber(vehicleOwner.taxNumber) === digits) {
      const owner = { id: vehicleOwner.id, label: displayCustomerName(vehicleOwner) }
      return {
        customer: vehicleOwner,
        customerCreated: false,
        matchedBy: "taxNumber",
        warnings: [taxNumberOwnerReusedWarning(owner)],
      }
    }
    const owner = await findTaxNumberOwner(db, workshopId, digits)
    if (owner) {
      const existing = await db.customer.findFirst({ where: { id: owner.id, workshopId } })
      if (existing) {
        return {
          customer: existing,
          customerCreated: false,
          matchedBy: "taxNumber",
          warnings: [taxNumberOwnerReusedWarning(owner)],
        }
      }
    }
  }

  const created = await db.customer.create({
    data: {
      workshopId,
      type: "individual",
      firstName: ownerName,
      lastName: ownerSurname,
      fullName: `${ownerName} ${ownerSurname}`.trim(),
      phone,
      source: "walk_in",
      notes: "Ruhsat okuma ile oluşturuldu.",
      identityNumber: taxIdentity.identityNumber,
      taxNumber: taxIdentity.taxNumber,
    },
  })
  return { customer: created, customerCreated: true, matchedBy: "created", warnings: [] }
}

/**
 * Müşterinin boş kimlik/vergi numarasını ruhsattan doldurur. Vergi numarası
 * başka bir müşterideyse YALNIZ o alan atlanır (kimlik numarası yine yazılır)
 * ve uyarı döner; müşterinin kendisi eşleşmeden hariç tutulur.
 */
export async function backfillCaptureTaxIdentity(
  db: CaptureCustomerDb,
  workshopId: string,
  customer: Customer,
  taxIdentity: CustomerTaxIdentity,
): Promise<{ customer: Customer; warnings: string[] }> {
  const warnings: string[] = []
  const identityNumber =
    !customer.identityNumber && taxIdentity.identityNumber ? taxIdentity.identityNumber : null
  let taxNumber = !customer.taxNumber && taxIdentity.taxNumber ? taxIdentity.taxNumber : null

  if (taxNumber) {
    const owner = await findTaxNumberOwner(db, workshopId, taxNumber, customer.id)
    if (owner) {
      taxNumber = null
      warnings.push(taxNumberBackfillSkippedWarning(owner))
    }
  }

  if (!identityNumber && !taxNumber) return { customer, warnings }

  const updated = await db.customer.update({
    where: { id: customer.id },
    data: {
      ...(identityNumber ? { identityNumber } : {}),
      ...(taxNumber ? { taxNumber } : {}),
    },
  })
  return { customer: updated, warnings }
}

/**
 * Ruhsat onayının transaction'ını vergi no yarışına karşı BİR kez yeniden dener
 * (#1251). Kontrol ile yazım arasında başka bir istek aynı numarayı kaydederse
 * DB dizini yazımı reddeder ve transaction geri alınır; ikinci denemede
 * `resolveCaptureCustomer` numaranın sahibini bulup ona bağlanır,
 * `backfillCaptureTaxIdentity` de numarayı atlayıp uyarı verir. `run` her
 * denemede baştan çalışır, uyarılarını da kendisi üretmelidir. Başka hata ya da
 * ikinci bir ihlal olduğu gibi fırlatılır.
 */
export async function withTaxNumberRaceRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!isTaxNumberUniqueViolation(error)) throw error
    return run()
  }
}
