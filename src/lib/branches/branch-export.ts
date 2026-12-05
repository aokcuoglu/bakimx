import {
  CUSTOMER_PRICE_GROUPS,
  CUSTOMER_SOURCES,
  CUSTOMER_TAGS,
  CUSTOMER_TYPES,
  ORDER_STATUS,
  arrivalReasonLabel,
  fuelTypeLabel,
  transmissionLabel,
  vehicleTypeLabel,
} from "@/lib/constants"
import {
  COLLECTION_STATUS_LABELS,
  EXTENDED_PAYMENT_STATUS,
  PAYMENT_METHOD_LABELS,
  computePaymentStatus,
  computeRemainingAmount,
} from "@/lib/cashbox/status"
import { customerDisplayName, formatPhoneTR, normalizePhone } from "@/lib/format"
import { formatTrDate, formatTrDateTime } from "@/lib/format-date"
import { istanbulDayKey } from "@/lib/istanbul-time"
import { ORDER_ITEM_UNIT_LABELS, quantityToNumber, type QuantityLike } from "@/lib/orders/quantity"
import { calculateLineTotal, calculateOrderTotals } from "@/lib/totals"
import { sumKurus } from "@/lib/money"
import { slugifyWorkshopCode } from "@/lib/workshop-code"
import type { CsvCell } from "@/lib/reports/export"
import type { BranchExportDataset } from "@/lib/validations/branch"

/**
 * Şube kapatmadan önce CSV dışa aktarma (#1201) — saf biçimleme, DB'siz.
 * Sorgular `branch-export-db.ts`te. Alış fiyatı / tedarikçi / maliyet ve iç
 * kabul notu bilerek dışarıda: tedarikçi maliyeti ve marj sızmaz.
 */

export const BRANCH_EXPORT_META: Record<
  BranchExportDataset,
  { label: string; fileSlug: string; headers: string[] }
> = {
  customers: {
    label: "Müşteriler",
    fileSlug: "musteriler",
    headers: [
      "Müşteri Kimliği", "Tür", "Ad Soyad / Unvan", "Yetkili Kişi", "Telefon", "Telefon 2", "E-posta",
      "İl", "İlçe", "Adres", "TC Kimlik No", "Vergi No", "Vergi Dairesi", "Etiket", "Kaynak",
      "Fiyat Grubu", "İskonto (%)", "Risk Notu", "Notlar", "WhatsApp İzni", "SMS İzni",
      "E-posta İzni", "KVKK Onay Tarihi", "Kayıt Tarihi",
    ],
  },
  vehicles: {
    label: "Araçlar",
    fileSlug: "araclar",
    headers: [
      "Araç Kimliği", "Plaka", "Marka", "Model", "Ticari Adı", "Araç Tipi", "Model Yılı", "Kilometre",
      "Şasi No", "Motor No", "Renk", "Yakıt", "Vites", "İlk Tescil Tarihi", "Silindir Hacmi",
      "Motor Gücü", "Muayene Geçerlilik", "Müşteri", "Müşteri Telefonu", "Müşteri Kimliği", "Notlar",
      "Kayıt Tarihi",
    ],
  },
  orders: {
    label: "İş emirleri",
    fileSlug: "is-emirleri",
    headers: [
      "İş Emri No", "Durum", "Geliş Nedeni", "Açılış Tarihi", "Tamamlanma Tarihi", "Plaka", "Araç",
      "Kabul Kilometresi", "Müşteri", "Müşteri Telefonu", "Müşteri Kimliği", "Müşteri Şikayeti", "Usta",
      "İndirim (TL)", "KDV Oranı (%)", "Genel Toplam (TL)", "Ödenen (TL)", "Kalan (TL)", "Ödeme Durumu",
      "Fatura No", "Fatura Tarihi", "İş Emri Notu", "Kalem Türü", "Kalem Adı", "Stok Kodu",
      "Kalem Markası", "Miktar", "Birim", "Birim Fiyat (TL)", "Kalem Toplamı (TL)", "KDV'ye Tabi",
      "Kalem Notu",
    ],
  },
  cashbox: {
    label: "Kasa hareketleri",
    fileSlug: "kasa-hareketleri",
    headers: [
      "Tahsilat Kimliği", "Ödeme Tarihi", "Müşteri", "Müşteri Telefonu", "Müşteri Kimliği", "İş Emri No",
      "Tutar (TL)", "Para Birimi", "Yöntem", "Durum", "Referans No", "Not", "İptal Nedeni", "Kayıt Tarihi",
    ],
  },
}

export const ORDER_ITEM_TYPE_LABELS: Record<string, string> = {
  part: "Yedek Parça",
  labor: "İşçilik",
  external_labor: "Dış İşçilik",
}

/** Kuruş → "1234,50": ondalık virgül, binlik ayracı ve ₺ yok. */
export function kurusToCsvAmount(kurus: number | null | undefined): string {
  if (kurus == null || !Number.isFinite(kurus)) return ""
  const value = Math.trunc(kurus)
  const sign = value < 0 ? "-" : ""
  const abs = Math.abs(value)
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`
}

/** Baz puan → yüzde: 2000 → "20", 1850 → "18,5". */
export function bpsToCsvPercent(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return ""
  return String(bps / 100).replace(".", ",")
}

export const csvDate = (d: Date | null | undefined): string => (d ? formatTrDate(d) : "")
export const csvDateTime = (d: Date | null | undefined): string => (d ? formatTrDateTime(d) : "")
/**
 * Telefon sütunları: 10 haneli Türk numarası (`+90…`, `0…`, boşluklu) `0544 515 74 08`
 * biçimine gelir — `+` ile başlayan değer formül nötrleyicisine takılıp `'` almasın.
 * Başka her değer olduğu gibi geçer (nötrleyici yine uygulanır).
 */
export function csvPhone(value: string | null | undefined): string | null {
  if (value == null) return null
  return normalizePhone(value).length === 10 ? formatPhoneTR(value) : value
}

const yesNo = (v: boolean): string => (v ? "Evet" : "Hayır")

function mapLabel(map: Record<string, { label: string }>, value: string | null | undefined): string {
  if (!value) return ""
  return map[value]?.label ?? value
}

function decimalComma(n: number): string {
  return String(n).replace(".", ",")
}

export function branchExportFilename(branchName: string, dataset: BranchExportDataset, now: Date): string {
  const slug = slugifyWorkshopCode(branchName) || "sube"
  return `bakimx-${slug}-${BRANCH_EXPORT_META[dataset].fileSlug}-${istanbulDayKey(now)}.csv`
}

type CustomerNameFields = {
  type?: string | null
  firstName?: string | null
  lastName?: string | null
  fullName?: string | null
  companyName?: string | null
  contactName?: string | null
}

export type CustomerExportInput = CustomerNameFields & {
  id: string
  type: string
  phone: string
  phone2: string | null
  email: string | null
  city: string | null
  district: string | null
  address: string | null
  identityNumber: string | null
  taxNumber: string | null
  taxOffice: string | null
  notes: string | null
  tag: string | null
  source: string | null
  priceGroup: string | null
  discountRate: number | null
  riskNote: string | null
  whatsappConsent: boolean
  smsConsent: boolean
  emailConsent: boolean
  kvkkApprovedAt: Date | null
  createdAt: Date
}

export function customerExportRow(c: CustomerExportInput): CsvCell[] {
  return [
    c.id,
    mapLabel(CUSTOMER_TYPES, c.type),
    customerDisplayName(c),
    c.contactName ?? null,
    csvPhone(c.phone),
    csvPhone(c.phone2),
    c.email,
    c.city,
    c.district,
    c.address,
    c.identityNumber,
    c.taxNumber,
    c.taxOffice,
    mapLabel(CUSTOMER_TAGS, c.tag),
    mapLabel(CUSTOMER_SOURCES, c.source),
    mapLabel(CUSTOMER_PRICE_GROUPS, c.priceGroup),
    bpsToCsvPercent(c.discountRate),
    c.riskNote,
    c.notes,
    yesNo(c.whatsappConsent),
    yesNo(c.smsConsent),
    yesNo(c.emailConsent),
    csvDateTime(c.kvkkApprovedAt),
    csvDateTime(c.createdAt),
  ]
}

export type VehicleExportInput = {
  id: string
  plate: string
  brand: string
  model: string
  commercialName: string | null
  vehicleType: string | null
  modelYear: number | null
  mileage: number | null
  vin: string | null
  engineNo: string | null
  color: string | null
  fuelType: string | null
  transmission: string | null
  firstRegistrationDate: string | null
  engineDisplacement: string | null
  enginePower: string | null
  inspectionValidUntil: string | null
  notes: string | null
  createdAt: Date
  customer: CustomerNameFields & { id: string; phone: string }
}

export function vehicleExportRow(v: VehicleExportInput): CsvCell[] {
  return [
    v.id,
    v.plate,
    v.brand,
    v.model,
    v.commercialName,
    vehicleTypeLabel(v.vehicleType),
    v.modelYear,
    v.mileage,
    v.vin,
    v.engineNo,
    v.color,
    fuelTypeLabel(v.fuelType),
    transmissionLabel(v.transmission),
    v.firstRegistrationDate,
    v.engineDisplacement,
    v.enginePower,
    v.inspectionValidUntil,
    customerDisplayName(v.customer),
    csvPhone(v.customer.phone),
    v.customer.id,
    v.notes,
    csvDateTime(v.createdAt),
  ]
}

export type OrderExportItemInput = {
  type: string
  name: string
  sku: string | null
  brand: string | null
  quantity: QuantityLike
  unit: string | null
  unitPrice: number | null
  totalPrice: number | null
  includeVat: boolean | null
  note: string | null
}

export type OrderExportInput = {
  workOrderNo: string | null
  status: string
  arrivalReason: string | null
  createdAt: Date
  completedAt: Date | null
  technicianName: string | null
  assignedTechnician: { fullName: string } | null
  discountAmount: number | null
  taxRate: number | null
  invoiceNo: string | null
  invoiceDate: Date | null
  notes: string | null
  intakeForm: {
    mileageAtIntake: number | null
    customerComplaint: string
    vehicle: { plate: string; brand: string; model: string }
    customer: CustomerNameFields & { id: string; phone: string }
  }
  items: OrderExportItemInput[]
  collections: { amount: number; status: string }[]
}

/** İş emri başına kalem sayısı kadar satır; kalemsiz emir tek satır (kalem sütunları boş). */
export function orderExportRows(o: OrderExportInput): CsvCell[][] {
  const totals = calculateOrderTotals(
    o.items,
    { discountAmount: o.discountAmount, taxRate: o.taxRate },
  )
  const paid = sumKurus(o.collections.filter((c) => c.status === "completed").map((c) => c.amount))
  const paymentStatus = computePaymentStatus(totals.grandTotal, paid)
  const customer = o.intakeForm.customer
  const vehicle = o.intakeForm.vehicle
  const head: CsvCell[] = [
    o.workOrderNo,
    mapLabel(ORDER_STATUS, o.status),
    o.arrivalReason ? arrivalReasonLabel(o.arrivalReason) : "",
    csvDateTime(o.createdAt),
    csvDateTime(o.completedAt),
    vehicle.plate,
    `${vehicle.brand} ${vehicle.model}`.trim(),
    o.intakeForm.mileageAtIntake,
    customerDisplayName(customer),
    csvPhone(customer.phone),
    customer.id,
    o.intakeForm.customerComplaint,
    o.assignedTechnician?.fullName ?? o.technicianName,
    kurusToCsvAmount(totals.discountAmount),
    bpsToCsvPercent(totals.taxRate),
    kurusToCsvAmount(totals.grandTotal),
    kurusToCsvAmount(paid),
    kurusToCsvAmount(computeRemainingAmount(totals.grandTotal, paid)),
    EXTENDED_PAYMENT_STATUS[paymentStatus].label,
    o.invoiceNo,
    csvDate(o.invoiceDate),
    o.notes,
  ]
  if (o.items.length === 0) return [[...head, "", "", "", "", "", "", "", "", "", ""]]
  return o.items.map((item) => [
    ...head,
    ORDER_ITEM_TYPE_LABELS[item.type] ?? item.type,
    item.name,
    item.sku,
    item.brand,
    decimalComma(quantityToNumber(item.quantity)),
    item.unit ? (ORDER_ITEM_UNIT_LABELS[item.unit as keyof typeof ORDER_ITEM_UNIT_LABELS] ?? item.unit) : "",
    kurusToCsvAmount(item.unitPrice),
    kurusToCsvAmount(calculateLineTotal(item)),
    yesNo(item.includeVat ?? true),
    item.note,
  ])
}

export type CollectionExportInput = {
  id: string
  paymentDate: Date
  amount: number
  currency: string
  method: string
  status: string
  referenceNo: string | null
  note: string | null
  cancellationReason: string | null
  createdAt: Date
  customer: CustomerNameFields & { id: string; phone: string }
  serviceOrder: { workOrderNo: string | null } | null
}

export function collectionExportRow(c: CollectionExportInput): CsvCell[] {
  return [
    c.id,
    csvDateTime(c.paymentDate),
    customerDisplayName(c.customer),
    csvPhone(c.customer.phone),
    c.customer.id,
    c.serviceOrder?.workOrderNo ?? "",
    kurusToCsvAmount(c.amount),
    c.currency,
    PAYMENT_METHOD_LABELS[c.method as keyof typeof PAYMENT_METHOD_LABELS] ?? c.method,
    COLLECTION_STATUS_LABELS[c.status as keyof typeof COLLECTION_STATUS_LABELS] ?? c.status,
    c.referenceNo,
    c.note,
    c.cancellationReason,
    csvDateTime(c.createdAt),
  ]
}
