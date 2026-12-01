import type { Customer, Prisma } from "@prisma/client"
import { customerDisplayName, normalizePhone } from "@/lib/format"
import { isConcurrentChangeError } from "@/lib/prisma-errors"

/**
 * Mükerrer müşteri kayıtlarını tek kayıtta birleştirme (#1237).
 *
 * Bir "ana kayıt" (survivor) kalır, kopyalar silinir. Kopyalara bağlı her satır
 * (araç, kabul, teklif, randevu, hatırlatma, tahsilat, OCR kaydı) ana kayda
 * taşınır; ana kayıtta boş olan iletişim/vergi alanları kopyadan doldurulur.
 * Hepsi tek transaction içinde: ara adımda hata olursa hiçbir şey değişmez.
 *
 * Bakiye ve tahsilat toplamları canlı hesaplanır (müşterinin kabulleri →
 * iş emri kalemleri ve tahsilatları), saklanan bir toplam yoktur; satırları
 * taşımak toplamları da taşır. `ServiceOrder` müşteri kolonu taşımaz.
 *
 * DB istemcisi parametre olarak alınır: testler sahte bir istemci verir,
 * `mock.module` gerekmez (repo-guardrails §7).
 */

export const MERGE_ERRORS = {
  empty: "Birleştirilecek müşteriyi seçin",
  self: "Bir müşteri kendisiyle birleştirilemez",
  notFound: "Müşteri bulunamadı veya bu iş yerine ait değil",
  changed: "Birleştirme sırasında kayıtlar değişti. Sayfayı yenileyip tekrar deneyin.",
} as const

/**
 * Ana kayıtta boşsa kopyadan doldurulan alanlar. Ad alanları, tip, etiket, fiyat
 * grubu, indirim ve iletişim izinleri bilinçli olarak YOK: onları ana kayıt
 * belirler. `phone` ayrı işlenir (bkz. `planCustomerMerge`).
 */
export const MERGE_BACKFILL_FIELDS = [
  "contactName",
  "phone2",
  "email",
  "city",
  "district",
  "address",
  "identityNumber",
  "taxNumber",
  "taxOffice",
  "notes",
  "riskNote",
  "source",
  "kvkkApprovedAt",
] as const

export type MergeBackfillField = (typeof MERGE_BACKFILL_FIELDS)[number]
export type MergeConflictField = MergeBackfillField | "phone"

export const MERGE_FIELD_LABELS: Record<MergeConflictField, string> = {
  phone: "Telefon",
  contactName: "Yetkili kişi",
  phone2: "İkinci telefon",
  email: "E-posta",
  city: "İl",
  district: "İlçe",
  address: "Adres",
  identityNumber: "TC kimlik no",
  taxNumber: "Vergi no",
  taxOffice: "Vergi dairesi",
  notes: "Notlar",
  riskNote: "Risk notu",
  source: "Müşteri kaynağı",
  kvkkApprovedAt: "KVKK onay tarihi",
}

/** Çakışma raporlanmayan alanlar: tarih iki kayıtta hemen her zaman farklıdır ve bilgi taşımaz. */
const NO_CONFLICT_FIELDS: ReadonlySet<MergeBackfillField> = new Set(["kvkkApprovedAt"])

export type MergeCustomerFields = Pick<Customer, "id" | "phone" | "createdAt" | MergeBackfillField>
export type MergeBackfill = Partial<Pick<Customer, MergeBackfillField>>

export type CustomerMergePlan = {
  backfill: MergeBackfill
  /** İki kayıtta da dolu ve farklı alanlar; ana kayıttaki değer korunur. */
  conflicts: MergeConflictField[]
}

type FieldValue = Customer[MergeBackfillField]

function isEmpty(value: FieldValue | undefined): boolean {
  if (value == null) return true
  if (typeof value === "string") return value.trim() === ""
  return false
}

function comparable(value: FieldValue | undefined): string {
  if (value == null) return ""
  if (value instanceof Date) return value.toISOString()
  return String(value).trim()
}

function clean(value: FieldValue): FieldValue {
  return typeof value === "string" ? value.trim() : value
}

/**
 * Saf birleştirme planı: ana kayıtta boş alanlar, kopyaların (en eskiden yeniye)
 * ilk dolu değeriyle doldurulur; ana kaydın dolu alanı her zaman kazanır.
 * Kopyanın telefonu ana kaydın telefonlarından farklıysa ve ikinci telefon boşsa
 * ikinci telefona yazılır; yer yoksa çakışma olarak raporlanır.
 */
export function planCustomerMerge(
  survivor: MergeCustomerFields,
  duplicates: readonly MergeCustomerFields[],
): CustomerMergePlan {
  const ordered = [...duplicates].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  const backfill: MergeBackfill = {}
  const conflicts = new Set<MergeConflictField>()
  const current = (field: MergeBackfillField): FieldValue =>
    (Object.hasOwn(backfill, field) ? backfill[field] : survivor[field]) as FieldValue
  const setBackfill = (field: MergeBackfillField, value: FieldValue) => {
    ;(backfill as Record<MergeBackfillField, FieldValue>)[field] = clean(value)
  }
  const survivorPhone = normalizePhone(survivor.phone || "")

  // Kopyanın ana telefonu, kopyanın ikinci telefonundan önce gelir.
  for (const dup of ordered) {
    const phone = normalizePhone(dup.phone || "")
    if (!phone || phone === survivorPhone) continue
    const phone2 = current("phone2")
    if (isEmpty(phone2)) setBackfill("phone2", phone)
    else if (normalizePhone(String(phone2)) !== phone) conflicts.add("phone")
  }

  for (const field of MERGE_BACKFILL_FIELDS) {
    for (const dup of ordered) {
      const value = dup[field]
      if (isEmpty(value)) continue
      // Kopyanın ikinci telefonu ana kaydın telefonuysa taşınacak bilgi yok.
      if (field === "phone2" && normalizePhone(String(value)) === survivorPhone) continue
      const existing = current(field)
      if (isEmpty(existing)) {
        setBackfill(field, value)
        continue
      }
      if (NO_CONFLICT_FIELDS.has(field)) continue
      if (comparable(existing) !== comparable(value)) conflicts.add(field)
    }
  }

  return { backfill, conflicts: [...conflicts] }
}

export type CustomerMergeCounts = {
  vehicles: number
  intakes: number
  quotes: number
  appointments: number
  reminders: number
  collections: number
}

const RELATION_COUNT_SELECT = {
  vehicles: true,
  intakes: true,
  quotes: true,
  appointments: true,
  reminders: true,
  collections: true,
} as const

export type CustomerMergeParty = { id: string; label: string; phone: string; counts: CustomerMergeCounts }

export type CustomerMergePreview = {
  survivor: CustomerMergeParty
  duplicates: CustomerMergeParty[]
  /** Ana kayda taşınacak satırlar (kopyaların toplamı). */
  totals: CustomerMergeCounts
  backfilled: MergeBackfillField[]
  conflicts: MergeConflictField[]
}

export type MergeInput = { workshopId: string; survivorId: string; duplicateIds: readonly string[] }

type MergeFailure = { ok: false; error: string }

function guardIds(input: MergeInput): { ok: true; duplicateIds: string[] } | MergeFailure {
  const duplicateIds = [...new Set(input.duplicateIds.filter(Boolean))]
  if (!input.survivorId || duplicateIds.length === 0) return { ok: false, error: MERGE_ERRORS.empty }
  if (duplicateIds.includes(input.survivorId)) return { ok: false, error: MERGE_ERRORS.self }
  return { ok: true, duplicateIds }
}

function sumCounts(rows: readonly CustomerMergeCounts[]): CustomerMergeCounts {
  const total: CustomerMergeCounts = { vehicles: 0, intakes: 0, quotes: 0, appointments: 0, reminders: 0, collections: 0 }
  for (const row of rows) {
    for (const key of Object.keys(total) as Array<keyof CustomerMergeCounts>) total[key] += row[key]
  }
  return total
}

type PreviewDatabase = {
  customer: Pick<Prisma.TransactionClient["customer"], "findMany">
}

/** Salt okunur önizleme: hangi kayıt kalır, ne taşınır, hangi alanlar dolar/çakışır. */
export async function getCustomerMergePreview(
  db: PreviewDatabase,
  input: MergeInput,
): Promise<{ ok: true; preview: CustomerMergePreview } | MergeFailure> {
  const guard = guardIds(input)
  if (!guard.ok) return guard
  const ids = [input.survivorId, ...guard.duplicateIds]
  const rows = await db.customer.findMany({
    where: { id: { in: ids }, workshopId: input.workshopId },
    include: { _count: { select: RELATION_COUNT_SELECT } },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const survivor = byId.get(input.survivorId)
  const duplicates = guard.duplicateIds.map((id) => byId.get(id))
  if (!survivor || duplicates.some((d) => !d)) return { ok: false, error: MERGE_ERRORS.notFound }
  const dups = duplicates as NonNullable<(typeof duplicates)[number]>[]

  const party = (c: typeof survivor): CustomerMergeParty => ({
    id: c.id,
    label: customerDisplayName(c),
    phone: c.phone,
    counts: { ...c._count },
  })
  const plan = planCustomerMerge(survivor, dups)
  const dupParties = dups.map(party)
  return {
    ok: true,
    preview: {
      survivor: party(survivor),
      duplicates: dupParties,
      totals: sumCounts(dupParties.map((d) => d.counts)),
      backfilled: Object.keys(plan.backfill) as MergeBackfillField[],
      conflicts: plan.conflicts,
    },
  }
}

export type CustomerMergeMoved = CustomerMergeCounts & { ocrLogs: number }

type MergeDatabase = {
  $transaction<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { timeout?: number },
  ): Promise<T>
}

class CustomerMergeError extends Error {}

/**
 * Kopyaları ana kayda birleştirir. `workshopId` çağıranın oturumundan gelir;
 * her sorgu onunla sınırlıdır, başka atölyenin kaydı "bulunamadı" sayılır.
 */
export async function mergeCustomers(
  db: MergeDatabase,
  input: MergeInput & { actorUserId: string | undefined },
): Promise<{ ok: true; moved: CustomerMergeMoved } | MergeFailure> {
  const guard = guardIds(input)
  if (!guard.ok) return guard
  const { workshopId, survivorId } = input
  const dupIds = guard.duplicateIds

  try {
    const moved = await db.$transaction(
      async (tx) => {
        const rows = await tx.customer.findMany({ where: { id: { in: [survivorId, ...dupIds] }, workshopId } })
        const byId = new Map(rows.map((r) => [r.id, r]))
        const survivor = byId.get(survivorId)
        const dups = dupIds.map((id) => byId.get(id))
        if (!survivor || dups.some((d) => !d)) throw new CustomerMergeError(MERGE_ERRORS.notFound)
        const duplicates = dups as Customer[]

        const scope = { customerId: { in: dupIds }, workshopId }
        const data = { customerId: survivorId }
        const result: CustomerMergeMoved = {
          vehicles: (await tx.vehicle.updateMany({ where: scope, data })).count,
          intakes: (await tx.vehicleIntakeForm.updateMany({ where: scope, data })).count,
          quotes: (await tx.quote.updateMany({ where: scope, data })).count,
          appointments: (await tx.appointment.updateMany({ where: scope, data })).count,
          reminders: (await tx.maintenanceReminder.updateMany({ where: scope, data })).count,
          collections: (await tx.collectionPayment.updateMany({ where: scope, data })).count,
          ocrLogs: (await tx.ocrLog.updateMany({ where: scope, data })).count,
        }

        const plan = planCustomerMerge(survivor, duplicates)
        const backfilled = Object.keys(plan.backfill) as MergeBackfillField[]
        if (backfilled.length > 0) {
          await tx.customer.update({ where: { id: survivorId, workshopId }, data: plan.backfill })
        }

        const deleted = await tx.customer.deleteMany({ where: { id: { in: dupIds }, workshopId } })
        if (deleted.count !== dupIds.length) throw new CustomerMergeError(MERGE_ERRORS.changed)

        await tx.auditLog.create({
          data: {
            workshopId,
            actorUserId: input.actorUserId,
            entityType: "Customer",
            entityId: survivorId,
            action: "customer_merged",
            metadataJson: JSON.stringify({
              merged: duplicates.map((d) => ({ id: d.id, name: customerDisplayName(d), phone: d.phone })),
              moved: result,
              backfilled,
              conflicts: plan.conflicts,
            }),
          },
        })
        return result
      },
      { timeout: 15_000 },
    )
    return { ok: true, moved }
  } catch (error) {
    if (error instanceof CustomerMergeError) return { ok: false, error: error.message }
    if (isConcurrentChangeError(error)) return { ok: false, error: MERGE_ERRORS.changed }
    throw error
  }
}
