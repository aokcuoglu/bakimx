"use server"

import { resolveGate } from "@/lib/action-gate-result"
import { assertBranchOpenTx } from "@/lib/branches/branch-open"
import { recordFirstWorkOrderConversion } from "@/lib/marketing-conversion-outbox"

import { prisma } from "@/lib/db"
import { requireFeatureWorkshop, requireWritableFeatureWorkshop } from "@/lib/auth"
import type { Permission } from "@/lib/roles"
import { revalidatePath } from "next/cache"
import { quoteCreateSchema, quoteStatusUpdateSchema, quoteItemActionSchema } from "@/lib/validations/quote"
import { getValidationError } from "@/lib/validations/shared"
import { generateQuoteNo, formatQuoteNo } from "@/lib/work-order-number"
import { generateUniqueWorkOrderNo } from "@/lib/work-order-number"
import { AuditLogAction } from "@/lib/audit"
import { notifyQuoteReady } from "@/lib/communications/triggers"
import { calculateOrderTotals } from "@/lib/totals"
import { recalcOrderPayment } from "@/lib/cashbox/recalc"
import { reserveStockInTx, getActiveWorkshopPart } from "@/lib/parts/stock-movement"

async function requireAuth() {
  return (await requireFeatureWorkshop("quotes")).user
}
function requireWritableWorkshop(permission: Permission) {
  return requireWritableFeatureWorkshop(permission, "quotes")
}

export async function createQuoteAction(formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.create"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId

  const raw: Record<string, unknown> = {}
  // NOTE: estimatedLaborTotal/estimatedPartsTotal/grandTotal are intentionally
  // NOT read from the client — they are derived from the line items on the
  // server. discountAmount is kuruş, taxRate is bps.
  const fields = ["customerId", "vehicleId", "title", "customerRequest", "internalNote", "validUntil", "status", "discountAmount", "taxRate"]
  for (const f of fields) {
    const v = formData.get(f)
    if (v && typeof v === "string" && v.trim()) raw[f] = v
  }

  const parsed = quoteCreateSchema.safeParse(raw)
  if (!parsed.success) return { error: getValidationError(parsed) }

  const { customerId, validUntil, ...data } = parsed.data

  const customer = await prisma.customer.findFirst({ where: { id: customerId, workshopId } })
  if (!customer) return { error: "Müşteri bulunamadı" }

  if (data.vehicleId) {
    const vehicle = await prisma.vehicle.findFirst({ where: { id: data.vehicleId, workshopId, customerId } })
    if (!vehicle) return { error: "Araç bulunamadı veya müşteriyle eşleşmiyor" }
  }

  // Parse + validate the line items first; the server is the single authority
  // over totals, so we never trust a client-sent grandTotal.
  const lineItems: Array<{ type: "part" | "labor"; name: string; sku: string | null; unit: string | null; quantity: number; unitPrice: number | null; totalPrice: number | null; note: string | null; partId: string | null; bakimxProductId: string | null; getirbakimProductId: string | null }> = []
  const itemsJson = formData.get("items")
  if (itemsJson && typeof itemsJson === "string") {
    let items: Array<Record<string, unknown>>
    try {
      items = JSON.parse(itemsJson) as Array<Record<string, unknown>>
    } catch {
      return { error: "Teklif kalemleri geçersiz" }
    }
    for (const item of items) {
      const parsedItem = quoteItemActionSchema.safeParse(item)
      if (parsedItem.success) {
        lineItems.push({
          type: parsedItem.data.type,
          name: parsedItem.data.name,
          sku: parsedItem.data.sku || null,
          unit: parsedItem.data.unit || null,
          quantity: parsedItem.data.quantity,
          unitPrice: parsedItem.data.unitPrice ?? null,
          totalPrice: parsedItem.data.totalPrice ?? null,
          note: parsedItem.data.note || null,
          partId: parsedItem.data.partId || null,
          // BAK-35 — BakımX kalemi stok bağı KURMAZ; kaynak bilgisi teklif
          // satırında durur ve çevrimde iş emri kalemine taşınır.
          bakimxProductId: parsedItem.data.bakimxProductId || null,
          getirbakimProductId: parsedItem.data.getirbakimProductId || null,
        })
      }
    }
  }

  const discountAmount = data.discountAmount ?? null // kuruş
  const taxRate = data.taxRate ?? null // bps

  // Authoritative totals computed from the line items (kuruş; taxRate in bps).
  const totals = calculateOrderTotals(lineItems, {
    discountAmount: discountAmount ?? 0,
    taxRate: taxRate ?? 0,
  })

  const quote = await prisma.quote.create({
    data: {
      workshopId,
      customerId,
      vehicleId: data.vehicleId || null,
      quoteNo: generateQuoteNo(),
      title: data.title || null,
      customerRequest: data.customerRequest || null,
      internalNote: data.internalNote || null,
      validUntil: validUntil ? new Date(validUntil) : null,
      status: data.status || "draft",
      discountAmount,
      taxRate,
      estimatedLaborTotal: totals.hasAnyPrice ? totals.laborTotal : null,
      estimatedPartsTotal: totals.hasAnyPrice ? totals.partsTotal : null,
      grandTotal: totals.hasAnyPrice ? totals.grandTotal : null,
    },
  })

  for (const item of lineItems) {
    await prisma.quoteItem.create({
      data: {
        workshopId,
        quoteId: quote.id,
        type: item.type,
        name: item.name,
        sku: item.sku,
        unit: item.unit,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice,
        note: item.note,
        partId: item.partId,
        bakimxProductId: item.bakimxProductId,
        getirbakimProductId: item.getirbakimProductId,
      },
    })
  }

  await AuditLogAction(workshopId, user.id, "Quote", quote.id, "quote_created")
  revalidatePath("/quotes")
  return { success: true, id: quote.id, quoteNo: quote.quoteNo || formatQuoteNo(quote) }
}

export async function updateQuoteStatusAction(formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId
  const quoteId = formData.get("quoteId") as string
  const newStatus = formData.get("status") as string

  if (!quoteId || !newStatus) return { error: "Eksik parametre" }

  const parsed = quoteStatusUpdateSchema.safeParse({ status: newStatus })
  if (!parsed.success) return { error: getValidationError(parsed) }

  const quote = await prisma.quote.findFirst({ where: { id: quoteId, workshopId } })
  if (!quote) return { error: "Teklif bulunamadı" }

  if (quote.status === "converted") return { error: "Araç kabulüne çevrilmiş teklifin durumu değiştirilemez" }
  if (quote.status === "cancelled") return { error: "İptal edilmiş teklifin durumu değiştirilemez" }

  await prisma.quote.update({
    where: { id: quoteId },
    data: { status: parsed.data.status },
  })

  await AuditLogAction(workshopId, user.id, "Quote", quoteId, `quote_status_${parsed.data.status}`)

  if (parsed.data.status === "sent") {
    const quoteWithDetails = await prisma.quote.findFirst({
      where: { id: quoteId, workshopId },
      include: { customer: true, vehicle: true },
    })
    if (quoteWithDetails) {
      const { formatKurus } = await import("@/lib/money")
      try {
        await notifyQuoteReady(
          workshopId,
          quote.customerId,
          quoteWithDetails.vehicle?.plate || null,
          quote.quoteNo || formatQuoteNo(quote),
          quote.grandTotal != null ? formatKurus(quote.grandTotal) : null,
          undefined,
          quoteId,
        )
      } catch (e) {
        console.error("[notifyQuoteReady] Teklif bildirimi gönderilemedi:", e)
      }
    }
  }

  revalidatePath(`/quotes/${quoteId}`)
  revalidatePath("/quotes")
  return { success: true }
}

export async function convertQuoteToWorkOrderAction(formData: FormData) {
  const gate = await resolveGate(() => requireWritableWorkshop("records.manage"))
  if (!gate.ok) return gate.result
  const { user } = gate.value
  const workshopId = user.workshopId
  const quoteId = formData.get("quoteId") as string
  if (!quoteId) return { error: "Teklif ID gerekli" }

  const quote = await prisma.quote.findFirst({
    where: { id: quoteId, workshopId },
    include: { items: true },
  })
  if (!quote) return { error: "Teklif bulunamadı" }
  if (quote.status === "converted") return { error: "Bu teklif zaten araç kabulüne çevrilmiş" }
  if (quote.status === "cancelled") return { error: "İptal edilmiş teklif araç kabulüne çevrilemez" }

  const customer = await prisma.customer.findFirst({ where: { id: quote.customerId, workshopId } })
  if (!customer) return { error: "Müşteri bulunamadı" }

  const resolvedVehicleId = quote.vehicleId
    ? (await prisma.vehicle.findFirst({ where: { id: quote.vehicleId, workshopId } }))?.id ?? null
    : await getFirstVehicle(workshopId, quote.customerId)

  if (!resolvedVehicleId) {
    return { error: "Dönüştürme için müşteriye ait bir araç bulunamadı" }
  }

  // Stok yeterliliğini önceden doğrula (transaction rollback'i önlemek için).
  // Pasiflemiş parçalar reddedilir.
  for (const item of quote.items) {
    if (item.type === "part" && item.partId && item.quantity > 0) {
      const part = await getActiveWorkshopPart(workshopId, item.partId)
      if (!part) {
        return { error: `"${item.name}" bulunamadı veya pasifleştirilmiş. Teklif çevrilemiyor.` }
      }
      if (part.stockQty < item.quantity) {
        return { error: `Yetersiz stok: ${part.name}. Mevcut: ${part.stockQty}, İhtiyaç: ${item.quantity}` }
      }
    }
  }

  const order = await prisma.$transaction(async (tx) => {
    await assertBranchOpenTx(tx, workshopId)
    const intake = await tx.vehicleIntakeForm.create({
      data: {
        workshopId,
        customerId: quote.customerId,
        vehicleId: resolvedVehicleId,
        customerComplaint: quote.customerRequest || "Tekliften dönüştürüldü",
        internalNote: quote.internalNote || undefined,
        status: "draft",
      },
    })

    const workOrderNo = await generateUniqueWorkOrderNo((candidate) =>
      tx.serviceOrder
        .findFirst({ where: { workshopId, workOrderNo: candidate }, select: { id: true } })
        .then((clash) => clash !== null)
    )

    const createdOrder = await tx.serviceOrder.create({
      data: {
        workshopId,
        intakeFormId: intake.id,
        workOrderNo,
        status: "draft",
        discountAmount: quote.discountAmount,
        taxRate: quote.taxRate,
        notes: `${quote.customerRequest || ""}\n\nTeklif No: ${formatQuoteNo(quote)}`.trim(),
      },
    })
    await recordFirstWorkOrderConversion(tx, workshopId)


    for (const item of quote.items) {
      const createdItem = await tx.serviceOrderItem.create({
        data: {
          workshopId,
          serviceOrderId: createdOrder.id,
          type: item.type === "part" ? "part" : "labor",
          name: item.name,
          // Parça no ve birim teklifte tutuluyor (#179) → iş emrine taşı, yoksa
          // katalogdan seçilen parçanın kimliği çevrimde kayboluyordu.
          sku: item.sku,
          unit: item.unit ?? undefined,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          note: item.note,
          partId: item.partId,
          // BAK-35 — BakımX bağı ve rozeti çevrimde kaybolmasın. Alış fiyatı
          // QuoteItem'da tutulmadığı için taşınamaz: teklif satırında yalnız
          // teklif edilen SATIŞ fiyatı vardır.
          bakimxProductId: item.bakimxProductId,
          getirbakimProductId: item.getirbakimProductId,
          source: item.bakimxProductId ? "bakimx" : item.getirbakimProductId ? "getirbakim" : undefined,
        },
      })
      // Teklif stok düşMEMİŞTİ — çevrim sırasında iş emrine düş. BakımX kaleminin
      // partId'si zaten yoktur (BakımX stoğu atölyenin stoğu değil).
      if (item.type === "part" && item.partId && item.quantity > 0) {
        await reserveStockInTx(
          tx,
          workshopId,
          item.partId,
          item.quantity,
          "work_order",
          createdItem.id,
          user.id,
          `Tekliften çevrim: ${item.name}`,
        )
      }
    }

    // Kalemler yazıldı: saklanan toplam (liste sıralaması, #831) ve ödeme
    // alanları aynı işlemde türetilir.
    await recalcOrderPayment(tx, createdOrder.id, workshopId)

    await tx.quote.update({
      where: { id: quoteId },
      data: { status: "converted", convertedServiceOrderId: createdOrder.id },
    })

    return createdOrder
  }).catch((err: unknown) => {
    if (err instanceof Error) {
      return { __error: err.message }
    }
    return { __error: "Teklif çevrilemedi" }
  })

  if ("__error" in order) {
    return { error: (order as { __error: string }).__error }
  }

  await AuditLogAction(workshopId, user.id, "Quote", quoteId, "quote_converted_to_work_order")
  await AuditLogAction(workshopId, user.id, "ServiceOrder", (order as { id: string }).id, "service_order_created_from_quote")
  revalidatePath(`/quotes/${quoteId}`)
  revalidatePath("/quotes")
  revalidatePath("/orders")
  return { success: true, orderId: (order as { id: string }).id }
}

export async function getQuotesAction(search?: string, status?: string) {
  const user = await requireAuth()
  const workshopId = user.workshopId

  const where: Record<string, unknown> = { workshopId }

  if (status && status !== "all") where.status = status

  if (search) {
    where.OR = [
      { quoteNo: { contains: search, mode: "insensitive" } },
      { customer: { phone: { contains: search } } },
      { customer: { firstName: { contains: search, mode: "insensitive" } } },
      { customer: { lastName: { contains: search, mode: "insensitive" } } },
      { customer: { fullName: { contains: search, mode: "insensitive" } } },
      { customer: { companyName: { contains: search, mode: "insensitive" } } },
      { vehicle: { plate: { contains: search, mode: "insensitive" } } },
    ]
  }

  const quotes = await prisma.quote.findMany({
    where: where as any, // eslint-disable-line @typescript-eslint/no-explicit-any
    include: {
      customer: { select: { id: true, firstName: true, lastName: true, fullName: true, companyName: true, type: true, phone: true } },
      vehicle: { select: { id: true, plate: true, brand: true, model: true } },
      items: { select: { id: true, type: true, quantity: true, unitPrice: true, totalPrice: true } },
      convertedServiceOrder: { select: { id: true, workOrderNo: true } },
    },
    orderBy: { createdAt: "desc" },
  })

  return quotes.map((q) => ({
    id: q.id,
    workshopId: q.workshopId,
    customerId: q.customerId,
    vehicleId: q.vehicleId,
    quoteNo: q.quoteNo || formatQuoteNo(q),
    status: q.status,
    title: q.title,
    customerRequest: q.customerRequest,
    internalNote: q.internalNote,
    validUntil: q.validUntil?.toISOString() ?? null,
    estimatedLaborTotal: q.estimatedLaborTotal,
    estimatedPartsTotal: q.estimatedPartsTotal,
    discountAmount: q.discountAmount,
    taxRate: q.taxRate,
    grandTotal: q.grandTotal,
    convertedServiceOrderId: q.convertedServiceOrderId,
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
    customer: q.customer,
    vehicle: q.vehicle,
    items: q.items,
    convertedServiceOrder: q.convertedServiceOrder,
  }))
}

export async function getQuoteCountsByStatus() {
  const user = await requireAuth()
  const workshopId = user.workshopId

  const statuses = ["draft", "sent", "accepted", "rejected", "expired", "converted", "cancelled"] as const
  const counts: Record<string, number> = {}

  for (const s of statuses) {
    counts[s] = await prisma.quote.count({ where: { workshopId, status: s } })
  }

  return counts
}

async function getFirstVehicle(workshopId: string, customerId: string): Promise<string | null> {
  const vehicle = await prisma.vehicle.findFirst({
    where: { workshopId, customerId },
    select: { id: true },
  })
  return vehicle?.id || null
}
