import "server-only"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { BRANCH_CLOSE_ERRORS } from "@/lib/branches/close-branch"
import {
  BRANCH_EXPORT_META,
  collectionExportRow,
  customerExportRow,
  orderExportRows,
  vehicleExportRow,
} from "@/lib/branches/branch-export"
import { csvLine, type CsvCell } from "@/lib/reports/export"
import type { BranchExportDataset } from "@/lib/validations/branch"

type Db = Prisma.TransactionClient

/** Sayfa boyutları: iş emirleri kalem/tahsilat taşıdığı için daha küçük. */
const BATCH = 1000
const ORDER_BATCH = 250
/** Akışta tek parçaya biriken en çok satır. */
const CHUNK_ROWS = 500

export type BranchExportTarget =
  | { ok: true; branch: { id: string; name: string }; accountWorkshopId: string }
  | { ok: false; status: 403 | 404 | 409; error: string }

/**
 * Dışa aktarılacak şubeyi çözer. Yalnız ana şube oturumu, kendi kuruluşunun açık
 * (kapatılmamış) bir müşteri şubesini indirebilir; ana şubenin kendisi ve başka
 * kuruluşun şubesi 404 verir (varlık sızdırılmaz).
 */
export async function resolveBranchExportTarget(
  session: { workshopId: string; organizationId: string | null },
  branchId: string,
  db: Db = prisma,
): Promise<BranchExportTarget> {
  const account = await resolveBillingAccount({ id: session.workshopId, organizationId: session.organizationId }, db)
  if (!account.isAccountWorkshop) return { ok: false, status: 403, error: BRANCH_CLOSE_ERRORS.not_account }
  const notFound = { ok: false, status: 404, error: BRANCH_CLOSE_ERRORS.not_found } as const
  if (!account.organizationId) return notFound
  const branch = await db.workshop.findFirst({
    where: { id: branchId, organizationId: account.organizationId, kind: "customer" },
    select: { id: true, name: true, closedAt: true },
  })
  if (!branch) return notFound
  if (branch.id === account.accountWorkshopId) return notFound
  if (branch.closedAt) return { ok: false, status: 409, error: BRANCH_CLOSE_ERRORS.already_closed }
  return {
    ok: true,
    branch: { id: branch.id, name: branch.name },
    accountWorkshopId: account.accountWorkshopId,
  }
}

const CUSTOMER_NAME_SELECT = {
  id: true,
  type: true,
  firstName: true,
  lastName: true,
  fullName: true,
  companyName: true,
  contactName: true,
  phone: true,
} as const

/** Anahtar kümeli sayfalama: imleç = son kimlik, `skip: 1`; satır sınırı yok. */
async function* paged<T extends { id: string }>(
  size: number,
  fetchPage: (page: { take: number; cursor?: { id: string }; skip?: number }) => Promise<T[]>,
): AsyncGenerator<T> {
  let last: string | undefined
  for (;;) {
    const rows = await fetchPage({ take: size, ...(last ? { cursor: { id: last }, skip: 1 } : {}) })
    for (const row of rows) yield row
    if (rows.length < size) return
    last = rows[rows.length - 1].id
  }
}

/**
 * Bir veri kümesinin satırları — yalnız `workshopId: branchId` (kiracı sınırı).
 * Alış fiyatı / tedarikçi / iç kabul notu seçilmez; fotoğraf okunmaz.
 */
export async function* branchExportRows(
  dataset: BranchExportDataset,
  branchId: string,
  db: Db = prisma,
): AsyncGenerator<CsvCell[]> {
  const where = { workshopId: branchId }
  switch (dataset) {
    case "customers": {
      const rows = paged(BATCH, (page) =>
        db.customer.findMany({
          where,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            ...CUSTOMER_NAME_SELECT,
            phone2: true,
            email: true,
            city: true,
            district: true,
            address: true,
            identityNumber: true,
            taxNumber: true,
            taxOffice: true,
            notes: true,
            tag: true,
            source: true,
            priceGroup: true,
            discountRate: true,
            riskNote: true,
            whatsappConsent: true,
            smsConsent: true,
            emailConsent: true,
            kvkkApprovedAt: true,
            createdAt: true,
          },
          ...page,
        }),
      )
      for await (const row of rows) yield customerExportRow(row)
      return
    }
    case "vehicles": {
      const rows = paged(BATCH, (page) =>
        db.vehicle.findMany({
          where,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            plate: true,
            brand: true,
            model: true,
            commercialName: true,
            vehicleType: true,
            modelYear: true,
            mileage: true,
            vin: true,
            engineNo: true,
            color: true,
            fuelType: true,
            transmission: true,
            firstRegistrationDate: true,
            engineDisplacement: true,
            enginePower: true,
            inspectionValidUntil: true,
            notes: true,
            createdAt: true,
            customer: { select: CUSTOMER_NAME_SELECT },
          },
          ...page,
        }),
      )
      for await (const row of rows) yield vehicleExportRow(row)
      return
    }
    case "orders": {
      const rows = paged(ORDER_BATCH, (page) =>
        db.serviceOrder.findMany({
          where,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            workOrderNo: true,
            status: true,
            arrivalReason: true,
            createdAt: true,
            completedAt: true,
            technicianName: true,
            assignedTechnician: { select: { fullName: true } },
            discountAmount: true,
            taxRate: true,
            invoiceNo: true,
            invoiceDate: true,
            notes: true,
            intakeForm: {
              select: {
                mileageAtIntake: true,
                customerComplaint: true,
                vehicle: { select: { plate: true, brand: true, model: true } },
                customer: { select: CUSTOMER_NAME_SELECT },
              },
            },
            // Alış fiyatı / tedarikçi alanları bilerek seçilmez (maliyet ve marj sızmaz).
            items: {
              where,
              orderBy: [{ createdAt: "asc" }, { id: "asc" }],
              select: {
                type: true,
                name: true,
                sku: true,
                brand: true,
                quantity: true,
                unit: true,
                unitPrice: true,
                totalPrice: true,
                includeVat: true,
                note: true,
              },
            },
            collections: { where, select: { amount: true, status: true } },
          },
          ...page,
        }),
      )
      for await (const order of rows) for (const row of orderExportRows(order)) yield row
      return
    }
    case "cashbox": {
      const rows = paged(BATCH, (page) =>
        db.collectionPayment.findMany({
          where,
          orderBy: [{ paymentDate: "asc" }, { id: "asc" }],
          select: {
            id: true,
            paymentDate: true,
            amount: true,
            currency: true,
            method: true,
            status: true,
            referenceNo: true,
            note: true,
            cancellationReason: true,
            createdAt: true,
            customer: { select: CUSTOMER_NAME_SELECT },
            serviceOrder: { select: { workOrderNo: true } },
          },
          ...page,
        }),
      )
      for await (const row of rows) yield collectionExportRow(row)
      return
    }
  }
}

const CSV_OPTIONS = { neutralizeFormulas: true } as const
const encoder = new TextEncoder()

/**
 * CSV akışı: BOM + başlık, sonra satırlar (`;` ayraç, CRLF, formül nötrlenmiş).
 * Bellekte tüm kümeyi tutmaz; hata olursa akış `error` ile kesilir (yarım dosya
 * başarı gibi görünmesin).
 */
export function branchExportStream(
  dataset: BranchExportDataset,
  branchId: string,
  db: Db = prisma,
): ReadableStream<Uint8Array> {
  const rows = branchExportRows(dataset, branchId, db)
  let headerSent = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        let chunk = ""
        if (!headerSent) {
          headerSent = true
          chunk = `﻿${csvLine(BRANCH_EXPORT_META[dataset].headers, ";", CSV_OPTIONS)}\r\n`
        }
        let count = 0
        while (count < CHUNK_ROWS) {
          const next = await rows.next()
          if (next.done) {
            controller.enqueue(encoder.encode(chunk))
            controller.close()
            return
          }
          chunk += `${csvLine(next.value, ";", CSV_OPTIONS)}\r\n`
          count++
        }
        controller.enqueue(encoder.encode(chunk))
      } catch (err) {
        controller.error(err)
      }
    },
    async cancel() {
      await rows.return(undefined)
    },
  })
}
