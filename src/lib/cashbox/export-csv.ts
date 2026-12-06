import type { AgingBucket, CollectionListRow, OpenReceivable } from "@/lib/cashbox/queries"
import { COLLECTION_STATUS_LABELS, EXTENDED_PAYMENT_STATUS, PAYMENT_METHOD_LABELS } from "@/lib/cashbox/status"
import { csvPhone, kurusToCsvAmount } from "@/lib/branches/branch-export"
import { customerDisplayName } from "@/lib/format"
import { istanbulDayKey } from "@/lib/istanbul-time"
import { generateCSV, type CsvCell, type CsvOptions } from "@/lib/reports/export"

/** Türkçe Excel çift tıklamayla `;` ayraçlı dosyayı sütunlara böler. */
export const CASHBOX_CSV_DELIMITER = ";"

/** Formül etkisizleştirme (#1469) ve Excel için CRLF. */
export const CASHBOX_CSV_OPTIONS = { neutralizeFormulas: true, eol: "\r\n" } as const satisfies CsvOptions

const BOM = "\uFEFF"

export const CASHBOX_EXPORT_HEADERS = {
  collections: ["Tarih", "Müşteri", "Telefon", "Araç Kabul", "Tutar", "Yöntem", "Durum", "Referans No", "Not"],
  receivables: ["Araç Kabul No", "Müşteri", "Telefon", "Araç", "Toplam", "Ödenen", "Kalan", "Ödeme Durumu", "Oluşturma Tarihi"],
  aging: ["Vade Grubu", "Toplam Tutar", "Müşteri Sayısı", "Müşteri", "Tutar"],
} as const

function label(map: Record<string, string>, key: string): string {
  return map[key] ?? key
}

export function collectionCsvRow(r: CollectionListRow): CsvCell[] {
  return [
    istanbulDayKey(new Date(r.paymentDate)),
    customerDisplayName(r.customer),
    csvPhone(r.customer.phone),
    r.serviceOrder?.workOrderNo || "",
    kurusToCsvAmount(r.amount),
    label(PAYMENT_METHOD_LABELS, r.method),
    label(COLLECTION_STATUS_LABELS, r.status),
    r.referenceNo || "",
    r.note || "",
  ]
}

export function receivableCsvRow(r: OpenReceivable): CsvCell[] {
  return [
    r.workOrderNo || "",
    customerDisplayName(r.customer),
    csvPhone(r.customer.phone),
    `${r.vehicle.plate} ${r.vehicle.brand} ${r.vehicle.model}`,
    kurusToCsvAmount(r.grandTotal),
    kurusToCsvAmount(r.paidAmount),
    kurusToCsvAmount(r.remainingAmount),
    EXTENDED_PAYMENT_STATUS[r.paymentStatus as keyof typeof EXTENDED_PAYMENT_STATUS]?.label ?? r.paymentStatus,
    istanbulDayKey(new Date(r.createdAt)),
  ]
}

/** Vade grubu toplamı ve sayısı yalnız grubun ilk satırında; boş grup tek satır. */
export function agingCsvRows(bucket: AgingBucket): CsvCell[][] {
  if (bucket.customers.length === 0) {
    return [[bucket.label, kurusToCsvAmount(bucket.totalAmount), bucket.count, "", ""]]
  }
  return bucket.customers.map((c, i) => [
    bucket.label,
    i === 0 ? kurusToCsvAmount(bucket.totalAmount) : "",
    i === 0 ? bucket.count : "",
    c.customerName,
    kurusToCsvAmount(c.amount),
  ])
}

export function buildCashboxCsv(headers: readonly string[], rows: CsvCell[][]): string {
  return BOM + generateCSV([...headers], rows, CASHBOX_CSV_DELIMITER, CASHBOX_CSV_OPTIONS) + CASHBOX_CSV_OPTIONS.eol
}

/** Liste dışa aktarma satır sınırı (tahsilatlar, açık alacaklar). */
export const CASHBOX_EXPORT_LIMIT = 5000

/** Tahsilat listesi dönemle süzülür; kesilince dönemi daraltmak işe yarar. */
export const COLLECTIONS_TRUNCATED_NOTE = `Liste ${CASHBOX_EXPORT_LIMIT} satırla sınırlandı, dönemi daraltın`

/** Açık alacakların dönem filtresi yok; tamamı yaşlandırma raporunda (sınırsız) görünür (#1480). */
export const RECEIVABLES_TRUNCATED_NOTE = `Liste en yeni ${CASHBOX_EXPORT_LIMIT} açık alacakla sınırlandı, tümü için yaşlandırma raporunu kullanın`

/** Sınırdan bir fazlası istenir (`limit + 1`); fazla satır varsa liste kesilmiştir. */
export function applyExportLimit<T>(rows: T[], limit: number = CASHBOX_EXPORT_LIMIT): { rows: T[]; truncated: boolean } {
  return rows.length > limit ? { rows: rows.slice(0, limit), truncated: true } : { rows, truncated: false }
}

function withTruncationNote(rows: CsvCell[][], truncated: boolean, note: string): CsvCell[][] {
  return truncated ? [...rows, [note]] : rows
}

export const collectionsCsv = (rows: CollectionListRow[], truncated = false): string =>
  buildCashboxCsv(CASHBOX_EXPORT_HEADERS.collections, withTruncationNote(rows.map(collectionCsvRow), truncated, COLLECTIONS_TRUNCATED_NOTE))

export const receivablesCsv = (rows: OpenReceivable[], truncated = false): string =>
  buildCashboxCsv(CASHBOX_EXPORT_HEADERS.receivables, withTruncationNote(rows.map(receivableCsvRow), truncated, RECEIVABLES_TRUNCATED_NOTE))

export const agingCsv = (buckets: AgingBucket[]): string =>
  buildCashboxCsv(CASHBOX_EXPORT_HEADERS.aging, buckets.flatMap(agingCsvRows))
