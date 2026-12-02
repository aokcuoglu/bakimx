"use server"

import { resolveGate } from "@/lib/action-gate-result"
import { assertBranchOpenTx, BranchClosedError } from "@/lib/branches/branch-open"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { addTimelineEvent } from "@/lib/intake/timeline"
import { serviceOrderItemSchema, serviceOrderItemUpdateSchema, purchaseItemCreateSchema, purchaseItemUpdateSchema, orderInvoiceSchema } from "@/lib/validations/order"
import { isArrivalReason, type ArrivalReasonKey } from "@/lib/constants"
import { revalidatePath } from "next/cache"
import { createServiceOrderForIntake } from "@/lib/orders/create-service-order"
import { findUnpricedItems, unpricedItemsMessage } from "@/lib/orders/pricing-guard"
import {
  findUndecidedPartsRequests,
  orderStatusNeedsPartsDecision,
  undecidedPartsRequestsMessage,
} from "@/lib/orders/parts-request-guard"
import { purchaseDeleteDecision } from "@/lib/orders/purchase-delete"
import { actorCan } from "@/lib/roles"
import { resolvePurchaseSellPrice } from "@/lib/parts/purchase-sell-price"
import { recalcOrderPayment } from "@/lib/cashbox/recalc"
import { reserveStockInTx, returnStockInTx, getActiveWorkshopPart } from "@/lib/parts/stock-movement"
import { getVisibleBakimxProduct } from "@/lib/parts/bakimx-catalog"
import { bakimxLineItemFields, type BakimxLineItemFields } from "@/lib/parts/bakimx-item"
import { getirbakimLineItemFields, type GetirbakimLineItemFields, isGetirbakimSelectable } from "@/lib/parts/getirbakim-item"
import { resolveGetirbakimProduct } from "@/lib/parts/getirbakim/search"
import { validateBakimxProductFitment } from "@/lib/parts/bakimx-fitment"
import { assertFeature, hasWorkshopFeature, type WorkshopEntitlementFields } from "@/lib/plan"
import { getStorageProvider, validateUploadFile, buildStoragePath } from "@/lib/storage"
import { assertIntakePhotoQuota } from "@/lib/photos/quota"
import { trDateToDate } from "@/lib/format"
import { parseIstanbulLocalDateTime } from "@/lib/istanbul-time"
import { closeOpenSessions, statusClosesLaborSessions } from "@/lib/technician/labor-session-close"
import { nanoid } from "nanoid"
import {
  canReplaceItemIdentity,
  replacementIdentityError,
  replacementStockMoves,
  type ReplacementSource,
} from "@/lib/orders/item-replace"
import { ORDER_ITEM_UNITS, quantityToNumber, validateQuantityForUnit } from "@/lib/orders/quantity"
import { isOrderStatus, canTransitionOrder, isIntakeStatus, canTransitionIntake, isOrderLocked } from "@/lib/status-transitions"
import type { OrderStatus, IntakeStatus } from "@prisma/client"
import { notifyWorkOrderCompleted, notifyPaymentReminder } from "@/lib/communications/triggers"
import { syncDeliveryToCalendar } from "@/lib/calendar/sync"
import { z } from "zod/v4"
import { lockDamageIntake } from "@/lib/intake/damage"
import { externalLaborCreatePrices, externalLaborUpdatePrices } from "@/lib/orders/external-labor-cost"

export async function createServiceOrderAction(intakeFormId: string) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const intake = await prisma.vehicleIntakeForm.findFirst({
    where: { id: intakeFormId, workshopId: user.workshopId },
  })
  if (!intake) return { error: "Kabul formu bulunamadı" }

  const existing = await prisma.serviceOrder.findFirst({
    where: { intakeFormId, workshopId: user.workshopId },
  })
  if (existing) return { error: "Bu kabul için zaten bir servis emri var", id: existing.id }

  const order = await prisma.$transaction((tx) =>
    createServiceOrderForIntake(tx, user.workshopId, intakeFormId),
  )

  await AuditLogAction(user.workshopId, user.id, "ServiceOrder", order.id, "service_order_created", undefined, order.id)

  await addTimelineEvent({
    workshopId: user.workshopId,
    intakeFormId,
    eventType: "work_order_created",
    description: "Araç kabulü oluşturuldu",
  })

  revalidatePath(`/orders/${order.id}`)
  revalidatePath("/orders")
  return { success: true, id: order.id }
}

/** İş emri iptalinde açık parça taleplerine yazılan gerekçe. */
const ORDER_CANCELLED_REQUEST_REASON = "Araç kabulü iptal edildi"

const orderItemCreateSchema = serviceOrderItemSchema.extend({
  sku: z.string().optional(),
  unit: z.enum(ORDER_ITEM_UNITS, { error: "Geçerli bir birim seçiniz" }).optional(),
  // Kalemin kaynağı: katalog akışı mı, manuel mi, BakımX kataloğu mu. Rozet +
  // raporlama içindir; `bakimx` gönderilse bile ürün doğrulanamazsa yazılmaz.
  source: z.enum(["catalog", "manual", "bakimx", "getirbakim"]).optional(),
  // Dış işçiliğin yaptırıldığı firma ("nerede yaptırıldı"). Yalnız
  // type=external_labor'da yazılır — parça/işçilik satırına tedarikçi sızmasın.
  supplierName: z.string().max(160).optional(),
  // Dış işçiliğin alış fiyatı — dışarıya ödenen (kuruş, KDV hariç, #749).
  // Yalnız type=external_labor'da kabul edilir; katalog kalemlerinin alış
  // fiyatı sunucuda ürün kaydından türetilir, istemciden gelmez.
  purchasePriceKurus: z.coerce
    .number()
    .int("Alış fiyatı kuruş (tam sayı) olmalıdır")
    .min(0, "Alış fiyatı negatif olamaz")
    .optional(),
})

type PartIdentityWorkshop = WorkshopEntitlementFields & { id: string }

type ResolvedPartIdentity =
  | { error: string }
  | {
      partId: string | null
      bakimxFields: BakimxLineItemFields | null
      getirbakimFields: GetirbakimLineItemFields | null
      catalogFields: BakimxLineItemFields | GetirbakimLineItemFields | null
    }

/**
 * Bir parça kaleminin kimliğini sunucuda doğrular ve çözer — kalem ekleme
 * (`addOrderItemAction`) ve modalda parçayı yerinde değiştirme
 * (`updateOrderItemAction`, #1339) aynı kapıdan geçer.
 *
 * - `partId`: atölyenin AKTİF stok kartı olmalı (paket kapısı `partsInventory`).
 * - BakımX kalemi (BAK-35): ürün sunucuda okunur ve kalemin kimlik + fiyat
 *   alanları ORADAN türetilir: istemcinin gönderdiği ad/fiyat yazılmaz,
 *   pasifleşmiş ya da yayından kalkmış ürün eklenemez, kapı kapalı atölye bu
 *   yoldan katalog kalemi yazamaz. Alan kuralları (partId/categoryId boş, fiyat
 *   `purchasePriceKurus`'a) tek yerde: lib/parts/bakimx-item.ts.
 * - GetirBakım kalemi: ürün atölyenin fiyatıyla çözülür (#1205), tedarik
 *   edilemeyen ürün reddedilir (#1149).
 * - Araç uyumluluğu (BAK-46): araç tipi kalem yazımından değil, siparişin
 *   kabul formundan okunur.
 */
async function resolvePartIdentity(
  workshop: PartIdentityWorkshop,
  workshopId: string,
  intakeFormId: string,
  input: {
    type: string
    partId: string | null
    bakimxProductId: string | null
    getirbakimProductId: string | null
    sku: string | undefined
  },
): Promise<ResolvedPartIdentity> {
  const partId = input.partId
  if (partId) {
    assertFeature(workshop, "partsInventory")
    const part = await getActiveWorkshopPart(workshopId, partId)
    if (!part) return { error: "Parça bulunamadı veya pasif" }
  }

  let bakimxFields: BakimxLineItemFields | null = null
  if (input.bakimxProductId) {
    // Katalog ürünü yalnız PARÇA kalemi olabilir; işçiliğe ürün bağı takılırsa
    // rozet ve raporlama anlamsızlaşır.
    if (input.type !== "part") return { error: "BakımX ürünü yalnız parça kalemine eklenebilir" }
    const gateOpen = hasWorkshopFeature(workshop, "bakimxCatalog")
    if (!gateOpen) return { error: "BakımX ürün kataloğu bu çalışma alanında kapalı." }
    // Araç süzgeci burada BİLEREK boş: araç uyumluluğu aşağıda siparişin kendi
    // aracıyla ayrıca doğrulanır (BAK-46). `workshop.id` iskonto için gerekir
    // (BAK-47) — fiyat atölye kaydından okunur, istemciden değil.
    const product = await getVisibleBakimxProduct(input.bakimxProductId, null, workshop.id)
    if (!product) return { error: "BakımX ürünü bulunamadı veya yayından kaldırılmış" }
    bakimxFields = bakimxLineItemFields(product)
  }

  let getirbakimFields: GetirbakimLineItemFields | null = null
  if (input.getirbakimProductId) {
    if (input.type !== "part") return { error: "GetirBakım ürünü yalnız parça kalemine eklenebilir" }
    if (bakimxFields) return { error: "Bir kalem hem BakımX hem GetirBakım kaynağı olamaz" }
    const gateOpen = hasWorkshopFeature(workshop, "getirbakimCatalog")
    if (!gateOpen) return { error: "GetirBakım kataloğu bu çalışma alanında kapalı." }
    const product = await resolveGetirbakimProduct(
      input.getirbakimProductId,
      input.sku,
      workshop.id,
    )
    if (!product) return { error: "GetirBakım ürünü bulunamadı veya şu anda doğrulanamadı" }
    if (!isGetirbakimSelectable(product)) return { error: "Bu GetirBakım ürünü şu anda tedarik edilemiyor" }
    getirbakimFields = getirbakimLineItemFields(product)
  }

  if (bakimxFields && input.bakimxProductId) {
    const intake = await prisma.vehicleIntakeForm.findUnique({
      where: { id: intakeFormId },
      select: { vehicle: { select: { catalogVehicleTypeId: true } } },
    })
    const vehicleTypeId = intake?.vehicle.catalogVehicleTypeId ?? null
    const fitmentValid = await validateBakimxProductFitment(input.bakimxProductId, vehicleTypeId)
    if (!fitmentValid) return { error: "BakımX ürünü seçili araç ile uyumlu değildir" }
  }

  return { partId, bakimxFields, getirbakimFields, catalogFields: bakimxFields ?? getirbakimFields }
}

export async function addOrderItemAction(formData: FormData) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user, workshop } = gate.value

  const raw = {
    serviceOrderId: formData.get("serviceOrderId") as string,
    type: formData.get("type") as string,
    name: (formData.get("name") as string || "").trim(),
    sku: (formData.get("sku") as string) || "",
    unit: (formData.get("unit") as string) || "",
    quantity: formData.get("quantity") as string,
    unitPrice: formData.get("unitPrice") as string,
    totalPrice: formData.get("totalPrice") as string,
    note: formData.get("note") as string,
    tecdocArticleId: formData.get("tecdocArticleId") as string,
    partId: formData.get("partId") as string,
    brand: formData.get("brand") as string,
    category: formData.get("category") as string,
    categoryId: formData.get("categoryId") as string,
    source: formData.get("source") as string,
    supplierName: (formData.get("supplierName") as string) || "",
    bakimxProductId: formData.get("bakimxProductId") as string,
    getirbakimProductId: formData.get("getirbakimProductId") as string,
    includeVat: formData.get("includeVat") as string,
    purchasePriceKurus: formData.get("purchasePriceKurus") as string | null,
  }

  const parsed = orderItemCreateSchema.safeParse({
    type: raw.type,
    name: raw.name,
    sku: raw.sku || undefined,
    unit: raw.unit || undefined,
    quantity: raw.quantity ? Number(raw.quantity) : 1,
    unitPrice: raw.unitPrice ? Number(raw.unitPrice) : undefined,
    totalPrice: raw.totalPrice ? Number(raw.totalPrice) : undefined,
    note: raw.note || undefined,
    tecdocArticleId: raw.tecdocArticleId ? Number(raw.tecdocArticleId) : undefined,
    partId: raw.partId || undefined,
    brand: raw.brand || undefined,
    category: raw.category || undefined,
    categoryId: raw.categoryId ? Number(raw.categoryId) : undefined,
    source: raw.source || undefined,
    supplierName: raw.supplierName.trim() || undefined,
    bakimxProductId: raw.bakimxProductId || undefined,
    getirbakimProductId: raw.getirbakimProductId || undefined,
    includeVat: raw.includeVat || undefined,
    purchasePriceKurus: raw.purchasePriceKurus ? Number(raw.purchasePriceKurus) : undefined,
  })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  if (parsed.data.purchasePriceKurus !== undefined && parsed.data.type !== "external_labor") {
    return { error: "Alış fiyatı yalnız dış işçilik kaleminde girilebilir" }
  }
  // Dış işçilikte satış fiyatı verilmezse alıştan ön-dolar (#749).
  const externalLaborPrices =
    parsed.data.type === "external_labor"
      ? externalLaborCreatePrices({
          unitPrice: parsed.data.unitPrice,
          purchasePriceKurus: parsed.data.purchasePriceKurus,
        })
      : null
  const quantityError = validateQuantityForUnit(parsed.data.quantity, parsed.data.unit, !!parsed.data.partId)
  if (quantityError) return { error: quantityError }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: raw.serviceOrderId, workshopId: user.workshopId },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (isOrderLocked(order.status)) return { error: "Teslim edilmiş veya iptal edilmiş araç kabulüne kalem eklenemez" }

  // Item prices are integer kuruş. Adding an item changes the order's
  // grandTotal, so re-derive paidAmount/remainingAmount/paymentStatus in the
  // same transaction (server authority).
  // partId set edildiyse parça kendi stoğumuzdan seçilmiştir: workshopId scope
  // doğrula, stok düş ve StockMovement (type=out) oluştur. BakımX/GetirBakım
  // kimliği sunucuda üründen çözülür — kurallar `resolvePartIdentity`de.
  const identity = await resolvePartIdentity(workshop, user.workshopId, order.intakeFormId, {
    type: parsed.data.type,
    partId: parsed.data.partId || null,
    bakimxProductId: parsed.data.bakimxProductId || null,
    getirbakimProductId: parsed.data.getirbakimProductId || null,
    sku: parsed.data.sku,
  })
  if ("error" in identity) return { error: identity.error }
  const { partId, bakimxFields, getirbakimFields, catalogFields } = identity

  let createdItemId: string | null = null
  try {
    createdItemId = await prisma.$transaction(async (tx) => {
      const created = await tx.serviceOrderItem.create({
        data: {
          workshopId: user.workshopId,
          serviceOrderId: raw.serviceOrderId,
          type: parsed.data.type,
          // BakımX kaleminde kimlik/fiyat alanları ürün kaydından gelir; kalan
          // her şey (miktar, not, satış fiyatı) kullanıcınındır.
          name: catalogFields?.name ?? parsed.data.name,
          sku: catalogFields?.sku ?? parsed.data.sku ?? null,
          unit: catalogFields?.unit ?? parsed.data.unit ?? null,
          quantity: parsed.data.quantity,
          unitPrice: externalLaborPrices
            ? externalLaborPrices.unitPrice
            : parsed.data.unitPrice ?? catalogFields?.unitPrice ?? null,
          totalPrice: parsed.data.totalPrice ?? null,
          note: parsed.data.note || null,
          tecdocArticleId: catalogFields ? null : parsed.data.tecdocArticleId ?? null,
          // BakımX/GetirBakım stoğu atölyenin stoğu DEĞİL → bağ kurulmaz, stok düşmez.
          partId: bakimxFields || getirbakimFields ? null : partId,
          brand: catalogFields ? catalogFields.brand : parsed.data.brand || null,
          category: catalogFields ? catalogFields.category : parsed.data.category || null,
          // BakımX/GetirBakım'da null: o kolon TecDoc düğüm id'si.
          categoryId: catalogFields ? null : parsed.data.categoryId ?? null,
          bakimxProductId: bakimxFields?.bakimxProductId ?? null,
          getirbakimProductId: getirbakimFields?.getirbakimProductId ?? null,
          // Alış fiyatı anlık görüntüdür: ürün sonradan zamlansa da bu satır donar.
          // Dış işçilikte dışarıya ödenen tutar (#749).
          purchasePriceKurus: externalLaborPrices
            ? externalLaborPrices.purchasePriceKurus
            : catalogFields?.purchasePriceKurus ?? null,
          source: catalogFields ? catalogFields.source : parsed.data.source ?? null,
          // "Nerede yaptırıldı" yalnız dış işçilikte anlamlıdır; diğer tiplerde
          // alan boş kalır (satın alma akışı kendi supplierName'ini kendisi yazar).
          supplierName:
            parsed.data.type === "external_labor" ? parsed.data.supplierName?.trim() || null : null,
          purchasedAt: parsed.data.type === "external_labor" ? new Date() : null,
          // Satır KDV'ye tabi mi (BAK-53). Varsayılan `false` (BAK-75): KDV
          // kimseye sorulmadan eklenmez — girilen tutar neyse Genel Toplam'a o
          // girer, KDV yalnız satırın tick'i açılınca üstüne biner.
          includeVat: parsed.data.includeVat ?? false,
        },
      })
      // Stok düş (sadece part'ı olan parça kalemleri için).
      if (!bakimxFields && !getirbakimFields && partId && parsed.data.type === "part") {
        await reserveStockInTx(
          tx,
          user.workshopId,
          partId,
          parsed.data.quantity,
          "work_order",
          created.id,
          user.id,
          `Araç kabul ${order.workOrderNo || ""}: ${parsed.data.name}`,
        )
      }
      await recalcOrderPayment(tx, raw.serviceOrderId, user.workshopId)
      return created.id
    })
  } catch (err) {
    // Yetersiz stok / pasif parça hatalarını kullanıcıya döndür.
    return { error: err instanceof Error ? err.message : "Kalem eklenemedi" }
  }

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrderItem",
    createdItemId,
    "order_item_added",
    JSON.stringify({
      name: parsed.data.name,
      type: parsed.data.type,
      quantity: parsed.data.quantity,
      unitPrice: parsed.data.unitPrice,
    }),
    raw.serviceOrderId,
  )

  revalidatePath(`/orders/${raw.serviceOrderId}`)
  return { success: true, id: createdItemId }
}

/**
 * Teknisyenin dışarıdan (firmadan) satın aldığı parçayı doğrudan iş emrine kalem
 * olarak ekler (source=purchase). Alış fiyatı/tedarikçi/tarih/alan teknisyen +
 * parça kutusu fotoğrafı kaydedilir; satış unitPrice'ı verilmezse alış fiyatından
 * otomatik doldurulur (masa sonradan bağımsız düzenler). Stok hareketi YOKtur (partId yok).
 *
 * Not: fotoğraf 8MB'a kadar olabildiğinden bu action server-action body limitine
 * takılmamak için /api/orders/purchases route'undan çağrılır (fetch + FormData).
 */
export async function addPurchaseItemAction(formData: FormData) {
  const { requireWritableFeatureWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableFeatureWorkshop("parts.purchase", "procurement"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const serviceOrderId = formData.get("serviceOrderId") as string
  const rawPurchasedAt = (formData.get("purchasedAt") as string) || ""
  const file = formData.get("file") as File | null

  const parsed = purchaseItemCreateSchema.safeParse({
    name: ((formData.get("name") as string) || "").trim(),
    sku: (formData.get("sku") as string) || undefined,
    quantity: formData.get("quantity") ? Number(formData.get("quantity")) : 1,
    purchasePriceKurus: formData.get("purchasePriceKurus")
      ? Number(formData.get("purchasePriceKurus"))
      : undefined,
    unitPrice: (formData.get("unitPrice") as string) || undefined,
    supplierName: (formData.get("supplierName") as string) || undefined,
    supplierId: (formData.get("supplierId") as string) || undefined,
    purchasedById: (formData.get("purchasedById") as string) || undefined,
    tecdocArticleId: (formData.get("tecdocArticleId") as string) || undefined,
    brand: (formData.get("brand") as string) || undefined,
    category: (formData.get("category") as string) || undefined,
    categoryId: (formData.get("categoryId") as string) || undefined,
  })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: serviceOrderId, workshopId: user.workshopId },
    select: { id: true, intakeFormId: true, status: true, workOrderNo: true },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (isOrderLocked(order.status)) return { error: "Teslim edilmiş veya iptal edilmiş araç kabulüne kalem eklenemez" }

  // İsteğe bağlı FK'ler kullanılmadan önce workshop-scope doğrulanır.
  const supplierId = parsed.data.supplierId || null
  if (supplierId) {
    const supplier = await prisma.supplier.findFirst({
      where: { id: supplierId, workshopId: user.workshopId },
      select: { id: true },
    })
    if (!supplier) return { error: "Tedarikçi bulunamadı" }
  }
  const purchasedById = parsed.data.purchasedById || null
  if (purchasedById) {
    const tech = await prisma.technician.findFirst({
      where: { id: purchasedById, workshopId: user.workshopId },
      select: { id: true },
    })
    if (!tech) return { error: "Teknisyen bulunamadı" }
  }

  const purchasedAt = trDateToDate(rawPurchasedAt) ?? new Date()
  const purchasePriceKurus = parsed.data.purchasePriceKurus

  // Fotoğraf yüklemesi transaction öncesinde (addPhotoAction deseni). Alış fotosu
  // dahili-yalnızdır; galeriler serviceOrderItemId != null ile filtreler.
  const photoId = nanoid()
  let photoUpload: { url: string; key: string; fileName: string; mimeType: string; sizeBytes: number; storageProvider: string } | null = null
  if (file && file.size > 0 && file.name) {
    const quota = await assertIntakePhotoQuota(user.workshopId, order.intakeFormId, 1)
    if (!quota.ok) return { error: quota.error }
    const validation = validateUploadFile(file)
    if (!validation.valid) return { error: validation.error }
    try {
      const storagePath = buildStoragePath(user.workshopId, order.intakeFormId, "purchase", photoId, file.name)
      const provider = await getStorageProvider()
      const result = await provider.upload(file, storagePath)
      photoUpload = {
        url: result.url,
        key: result.key,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storageProvider: process.env.STORAGE_PROVIDER || "mock",
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Dosya yükleme hatası"
      return { error: `Fotoğraf yüklenemedi: ${message}` }
    }
  }

  let createdItemId: string | null = null
  try {
    createdItemId = await prisma.$transaction(async (tx) => {
      if (photoUpload) {
        await lockDamageIntake(tx, order.intakeFormId, user.workshopId)
        const lockedQuota = await assertIntakePhotoQuota(user.workshopId, order.intakeFormId, 1, tx)
        if (!lockedQuota.ok) throw new Error(lockedQuota.error)
      }
      const created = await tx.serviceOrderItem.create({
        data: {
          workshopId: user.workshopId,
          serviceOrderId: order.id,
          type: "part",
          source: "purchase",
          name: parsed.data.name,
          sku: parsed.data.sku || null,
          quantity: parsed.data.quantity,
          // Satış fiyatı alıştan otomatik dolar; totalPrice null → recalc/totals.ts
          // unitPrice×quantity kullanır.
          unitPrice: resolvePurchaseSellPrice(
            parsed.data.unitPrice,
            purchasePriceKurus,
            actorCan(user, "order.edit"),
          ),
          totalPrice: null,
          // Katalog eşleşmesi (BAK-84): parça numarası araç kataloğunda çıktıysa
          // kalem TecDoc parçasına bağlanır. Stok/BakımX eşleşmesinde bu alanlar
          // boş kalır, yalnız ad/marka metni dolar (bkz. purchaseMatchFields).
          tecdocArticleId: parsed.data.tecdocArticleId ?? null,
          brand: parsed.data.brand || null,
          category: parsed.data.category || null,
          categoryId: parsed.data.categoryId ?? null,
          purchasePriceKurus,
          supplierName: parsed.data.supplierName || null,
          supplierId,
          purchasedAt,
          purchasedById,
        },
      })
      if (photoUpload) {
        await tx.vehiclePhoto.create({
          data: {
            id: photoId,
            workshopId: user.workshopId,
            intakeFormId: order.intakeFormId,
            serviceOrderId: order.id,
            serviceOrderItemId: created.id,
            type: "other",
            phase: "repair_progress",
            label: "Satın alma — parça kutusu",
            fileUrl: photoUpload.url,
            fileName: photoUpload.fileName,
            mimeType: photoUpload.mimeType,
            sizeBytes: photoUpload.sizeBytes,
            storageProvider: photoUpload.storageProvider,
            storageKey: photoUpload.key,
          },
        })
      }
      await recalcOrderPayment(tx, order.id, user.workshopId)
      return created.id
    })
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kalem eklenemedi" }
  }

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrderItem",
    createdItemId,
    "purchase_recorded",
    JSON.stringify({
      name: parsed.data.name,
      quantity: parsed.data.quantity,
      purchasePriceKurus,
      supplierName: parsed.data.supplierName || null,
      tecdocArticleId: parsed.data.tecdocArticleId ?? null,
      hasPhoto: !!photoUpload,
    }),
    order.id,
  )

  revalidatePath(`/orders/${order.id}`)
  revalidatePath(`/technician/orders/${order.id}`)
  revalidatePath("/purchases")
  return { success: true, id: createdItemId }
}

/**
 * Dış alım kalemini (source=purchase) günceller. İki yüzey çağırır:
 *   • masa tarafı satın alma detayı — tedarikçi, alış tarihi, alış fiyatı ve
 *     isteğe bağlı yeni parça kutusu fotoğrafı;
 *   • teknisyen kartındaki "Düzenle" (BAK-84) — parça adı, numarası, miktarı,
 *     markası ve katalog bağı (`tecdocArticleId`/`category`/`categoryId`).
 *
 * Satış unitPrice'ına DOKUNMAZ (oluşturma sonrası bağımsızdır). Alış fiyatı iş
 * emri toplamını etkilemez; MİKTAR etkiler → yalnız o değişince recalc koşar.
 * Durum/rol kapısı `purchaseDeleteDecision` ile silme ile ortaktır.
 */
export async function updatePurchaseItemAction(itemId: string, orderId: string, formData: FormData) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("parts.purchase"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const item = await prisma.serviceOrderItem.findFirst({
    where: { id: itemId, workshopId: user.workshopId },
    select: { id: true, source: true, serviceOrderId: true },
  })
  if (!item) return { error: "Kalem bulunamadı" }
  if (item.source !== "purchase") return { error: "Bu kalem bir dış alım değil" }
  if (item.serviceOrderId !== orderId) return { error: "Kalem bu araç kabulüne ait değil" }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
    select: { id: true, intakeFormId: true, status: true },
  })
  if (!order) return { error: "Servis emri bulunamadı" }

  // Düzenleme silme ile AYNI kapıdan geçer (BAK-84): kalemin adını/numarasını/
  // miktarını değiştirmek de kimliğini ve tutarını değiştirir, silemeyen rol
  // düzenleyememeli (tek kaynak: purchaseDeleteDecision).
  const decision = purchaseDeleteDecision(order.status, actorCan(user, "order.edit"))
  if (!decision.allowed) return { error: decision.reason }

  const has = (k: string) => formData.get(k) !== null
  const parsed = purchaseItemUpdateSchema.safeParse({
    purchasePriceKurus: has("purchasePriceKurus") ? Number(formData.get("purchasePriceKurus")) : undefined,
    supplierName: has("supplierName") ? (formData.get("supplierName") as string) : undefined,
    supplierId: has("supplierId") ? ((formData.get("supplierId") as string) || null) : undefined,
    name: has("name") ? ((formData.get("name") as string) || "").trim() : undefined,
    sku: has("sku") ? ((formData.get("sku") as string) || null) : undefined,
    quantity: has("quantity") ? Number(formData.get("quantity")) : undefined,
    brand: has("brand") ? ((formData.get("brand") as string) || null) : undefined,
    category: has("category") ? ((formData.get("category") as string) || null) : undefined,
    categoryId: has("categoryId") ? ((formData.get("categoryId") as string) || null) : undefined,
    tecdocArticleId: has("tecdocArticleId") ? ((formData.get("tecdocArticleId") as string) || null) : undefined,
  })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }

  const data: {
    purchasePriceKurus?: number
    supplierName?: string | null
    supplierId?: string | null
    purchasedAt?: Date
    name?: string
    sku?: string | null
    quantity?: number
    brand?: string | null
    category?: string | null
    categoryId?: number | null
    tecdocArticleId?: number | null
  } = {}
  if (parsed.data.purchasePriceKurus !== undefined) data.purchasePriceKurus = parsed.data.purchasePriceKurus
  if (parsed.data.name !== undefined) data.name = parsed.data.name
  if (parsed.data.sku !== undefined) data.sku = parsed.data.sku || null
  if (parsed.data.quantity !== undefined) data.quantity = parsed.data.quantity
  if (parsed.data.brand !== undefined) data.brand = parsed.data.brand || null
  if (parsed.data.category !== undefined) data.category = parsed.data.category || null
  if (parsed.data.categoryId !== undefined) data.categoryId = parsed.data.categoryId ?? null
  if (parsed.data.tecdocArticleId !== undefined) data.tecdocArticleId = parsed.data.tecdocArticleId ?? null
  if (parsed.data.supplierName !== undefined) data.supplierName = parsed.data.supplierName || null
  if (parsed.data.supplierId !== undefined) {
    const sid = parsed.data.supplierId || null
    if (sid) {
      const supplier = await prisma.supplier.findFirst({
        where: { id: sid, workshopId: user.workshopId },
        select: { id: true },
      })
      if (!supplier) return { error: "Tedarikçi bulunamadı" }
    }
    data.supplierId = sid
  }
  if (has("purchasedAt")) {
    const d = trDateToDate(formData.get("purchasedAt") as string)
    if (d) data.purchasedAt = d
  }

  // İsteğe bağlı yeni fotoğraf: eskisini geçmiş olarak bırakır, yenisini bağlar.
  const file = formData.get("file") as File | null
  let photoUpload: { url: string; key: string; fileName: string; mimeType: string; sizeBytes: number; storageProvider: string; id: string } | null = null
  if (file && file.size > 0 && file.name) {
    const quota = await assertIntakePhotoQuota(user.workshopId, order.intakeFormId, 1)
    if (!quota.ok) return { error: quota.error }
    const validation = validateUploadFile(file)
    if (!validation.valid) return { error: validation.error }
    try {
      const newPhotoId = nanoid()
      const storagePath = buildStoragePath(user.workshopId, order.intakeFormId, "purchase", newPhotoId, file.name)
      const provider = await getStorageProvider()
      const result = await provider.upload(file, storagePath)
      photoUpload = {
        id: newPhotoId,
        url: result.url,
        key: result.key,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storageProvider: process.env.STORAGE_PROVIDER || "mock",
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Dosya yükleme hatası"
      return { error: `Fotoğraf yüklenemedi: ${message}` }
    }
  }

  if (Object.keys(data).length === 0 && !photoUpload) {
    return { error: "Güncellenecek bir alan yok" }
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (photoUpload) {
        await lockDamageIntake(tx, order.intakeFormId, user.workshopId)
        const lockedQuota = await assertIntakePhotoQuota(user.workshopId, order.intakeFormId, 1, tx)
        if (!lockedQuota.ok) throw new Error(lockedQuota.error)
      }
      if (Object.keys(data).length > 0) {
        const updRes = await tx.serviceOrderItem.updateMany({
          where: { id: itemId, workshopId: user.workshopId },
          data,
        })
        if (updRes.count !== 1) throw new Error("Kalem bulunamadı")
        // Miktar satır toplamını değiştirir (totalPrice null → unitPrice×quantity),
        // dolayısıyla iş emri tahsilat durumunu da. Alış fiyatı/tedarikçi
        // düzenlemeleri toplama dokunmadığı için recalc YALNIZ burada gerekir.
        if (data.quantity !== undefined) {
          await recalcOrderPayment(tx, orderId, user.workshopId)
        }
      }
      if (photoUpload) {
        await tx.vehiclePhoto.create({
          data: {
            id: photoUpload.id,
            workshopId: user.workshopId,
            intakeFormId: order.intakeFormId,
            serviceOrderId: order.id,
            serviceOrderItemId: itemId,
            type: "other",
            phase: "repair_progress",
            label: "Satın alma — parça kutusu",
            fileUrl: photoUpload.url,
            fileName: photoUpload.fileName,
            mimeType: photoUpload.mimeType,
            sizeBytes: photoUpload.sizeBytes,
            storageProvider: photoUpload.storageProvider,
            storageKey: photoUpload.key,
          },
        })
      }
    })
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kalem güncellenemedi" }
  }

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrderItem",
    itemId,
    "purchase_updated",
    JSON.stringify({ changes: data, photoReplaced: !!photoUpload }),
    orderId,
  )

  revalidatePath(`/orders/${orderId}`)
  revalidatePath(`/technician/orders/${orderId}`)
  revalidatePath("/purchases")
  return { success: true }
}

/**
 * Kalemin fiziksel silinmesi + yan etkileri: bağlı parça-kutusu fotoğrafları,
 * stok iadesi, tahsilat yeniden hesabı, denetim kaydı, cache tazeleme.
 *
 * Yetki kapısı ve durum kuralı BİLEREK burada değil, çağıranda durur —
 * `removeOrderItemAction` (ofis, `order.edit`) ile `removePurchaseItemAction`
 * (dış alım, `parts.purchase` + BAK-83 kuralı) farklı kapılardan geçer ama
 * silmenin kendisi tek yerde kalır.
 */
async function deleteOrderItemRecord(
  user: { id: string; workshopId: string },
  item: { id: string; name: string; type: string; quantity: number | { toNumber(): number }; source: string | null; partId: string | null },
  orderId: string,
  auditAction: string,
) {
  const itemId = item.id

  // Dış alım kaleminin bağlı parça-kutusu fotoğraflarını topla (FK ON DELETE SET
  // NULL olduğu için satır silinince foto yetim kalır → açıkça temizlenir).
  const purchasePhotos =
    item.source === "purchase"
      ? await prisma.vehiclePhoto.findMany({
          where: { serviceOrderItemId: itemId, workshopId: user.workshopId },
          select: { id: true, storageKey: true },
        })
      : []

  const deleteResult = await prisma.$transaction(async (tx) => {
    // Bağlı alış fotoğraflarının DB kayıtları (FK'yi null'a çekmeden önce sil).
    if (purchasePhotos.length > 0) {
      await tx.vehiclePhoto.deleteMany({
        where: { serviceOrderItemId: itemId, workshopId: user.workshopId },
      })
    }
    // Önce silme (aşağıdaki iade zaten parçayı getirecek).
    const result = await tx.serviceOrderItem.deleteMany({
      where: { id: itemId, workshopId: user.workshopId },
    })
    if (result.count > 0) {
      // partId set olan parça kalemi ise stok iade et.
      const itemQuantity = quantityToNumber(item.quantity)
      if (item.partId && item.type === "part" && itemQuantity > 0) {
        await returnStockInTx(
          tx,
          user.workshopId,
          item.partId,
          itemQuantity,
          "work_order",
          itemId,
          user.id,
          `Araç kabulünden silindi: ${item.name}`,
        )
      }
      await recalcOrderPayment(tx, orderId, user.workshopId)
    }
    return result
  })
  if (deleteResult.count === 0) return { error: "Kalem bulunamadı" }

  // Storage nesnelerini best-effort sil — hata DB silmeyi geri almaz, yalnız loglanır.
  if (purchasePhotos.length > 0) {
    try {
      const provider = await getStorageProvider()
      await Promise.all(
        purchasePhotos
          .filter((p) => p.storageKey)
          .map((p) => provider.delete(p.storageKey as string)),
      )
    } catch (err) {
      await AuditLogAction(
        user.workshopId,
        user.id,
        "VehiclePhoto",
        itemId,
        "photo_storage_delete_error",
        JSON.stringify({ error: err instanceof Error ? err.message : "bilinmeyen", count: purchasePhotos.length }),
        orderId,
      )
    }
  }

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrderItem",
    itemId,
    auditAction,
    JSON.stringify({ name: item.name, type: item.type, quantity: quantityToNumber(item.quantity), source: item.source }),
    orderId,
  )

  revalidatePath(`/orders/${orderId}`)
  if (item.source === "purchase") {
    revalidatePath(`/technician/orders/${orderId}`)
    revalidatePath("/purchases")
  }
  return { success: true }
}

export async function removeOrderItemAction(itemId: string, orderId: string) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user, workshop } = gate.value

  const item = await prisma.serviceOrderItem.findFirst({
    where: { id: itemId, workshopId: user.workshopId },
  })
  if (!item) return { error: "Kalem bulunamadı" }
  if (item.partId) assertFeature(workshop, "partsInventory")

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (isOrderLocked(order.status)) return { error: "Teslim edilmiş veya iptal edilmiş araç kabulünden kalem silinemez" }

  return deleteOrderItemRecord(user, item, orderId, "order_item_removed")
}

/**
 * Teknisyen ekranındaki "Dışarıdan Alınan Parçalar" kaydını siler (BAK-83).
 *
 * Aynı satır iş emri kalem tablosunda da durduğu için silme HER İKİ yüzeyden
 * birden kaldırır; toplam ve tahsilat yeniden hesaplanır, parça-kutusu fotoğrafı
 * ve /purchases listesi de düşer. Kapı `parts.purchase`: parçayı kaydeden kişi
 * (çırak dahil) kendi hatasını düzeltebilmeli. Durum kuralı
 * `purchaseDeleteDecision`'da — teslim/iptal edilmiş emirde kimse, teslime hazır
 * emirde yalnız `order.edit` taşıyanlar silebilir.
 */
export async function removePurchaseItemAction(itemId: string, orderId: string) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("parts.purchase"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const item = await prisma.serviceOrderItem.findFirst({
    where: { id: itemId, workshopId: user.workshopId },
  })
  if (!item) return { error: "Kalem bulunamadı" }
  if (item.source !== "purchase") return { error: "Bu kalem bir dış alım değil" }
  if (item.serviceOrderId !== orderId) return { error: "Kalem bu araç kabulüne ait değil" }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
    select: { id: true, status: true },
  })
  if (!order) return { error: "Servis emri bulunamadı" }

  const decision = purchaseDeleteDecision(order.status, actorCan(user, "order.edit"))
  if (!decision.allowed) return { error: decision.reason }

  return deleteOrderItemRecord(user, item, orderId, "purchase_removed")
}

export async function updateOrderItemAction(itemId: string, orderId: string, formData: FormData) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user, workshop } = gate.value

  const item = await prisma.serviceOrderItem.findFirst({
    where: { id: itemId, workshopId: user.workshopId },
    include: { externalProcurementItem: { select: { id: true } } },
  })
  if (!item) return { error: "Kalem bulunamadı" }
  if (item.partId) assertFeature(workshop, "partsInventory")

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (item.serviceOrderId !== orderId) return { error: "Kalem bu araç kabulüne ait değil" }
  if (isOrderLocked(order.status)) return { error: "Teslim edilmiş veya iptal edilmiş araç kabulü düzenlenemez" }

  // Yalnızca formData'da gerçekten bulunan alanlar patch'lenir (kısmi güncelleme).
  const has = (k: string) => formData.get(k) !== null
  const raw = {
    name: has("name") ? (formData.get("name") as string).trim() : undefined,
    sku: has("sku") ? (formData.get("sku") as string) : undefined,
    unit: has("unit") ? (formData.get("unit") as string) : undefined,
    quantity: has("quantity") ? Number(formData.get("quantity")) : undefined,
    unitPrice: has("unitPrice") ? Number(formData.get("unitPrice")) : undefined,
    note: has("note") ? (formData.get("note") as string) : undefined,
    supplierName: has("supplierName") ? (formData.get("supplierName") as string) : undefined,
    brand: has("brand") ? (formData.get("brand") as string) : undefined,
    category: has("category") ? (formData.get("category") as string) : undefined,
    categoryId: has("categoryId")
      ? ((formData.get("categoryId") as string) === "" ? null : Number(formData.get("categoryId")))
      : undefined,
    tecdocArticleId: has("tecdocArticleId")
      ? ((formData.get("tecdocArticleId") as string) === "" ? null : Number(formData.get("tecdocArticleId")))
      : undefined,
    includeVat: has("includeVat") ? (formData.get("includeVat") as string) : undefined,
    // Parçayı yerinde değiştirme (#1339): boş değer = bağ yok.
    source: has("source") ? (formData.get("source") as string) : undefined,
    partId: has("partId") ? (formData.get("partId") as string) || null : undefined,
    bakimxProductId: has("bakimxProductId") ? (formData.get("bakimxProductId") as string) || null : undefined,
    getirbakimProductId: has("getirbakimProductId")
      ? (formData.get("getirbakimProductId") as string) || null
      : undefined,
    // Boş değer "değiştirme" demektir: 0'a çevrilseydi alışı izleyen satış
    // fiyatı da sessizce 0'a inerdi.
    purchasePriceKurus:
      has("purchasePriceKurus") && formData.get("purchasePriceKurus") !== ""
        ? Number(formData.get("purchasePriceKurus"))
        : undefined,
  }

  const parsed = serviceOrderItemUpdateSchema.safeParse(raw)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  if (
    (parsed.data.supplierName !== undefined || has("purchasedAt")) &&
    item.type !== "external_labor"
  ) {
    return { error: "Tedarikçi ve tarih yalnız dış işçilik kaleminde güncellenebilir" }
  }
  // Dış alım parçasının alışı kendi kapısından (updatePurchaseItemAction),
  // katalog kaleminin alışı ürün kaydından gelir; bu yol yalnız dış işçilik içindir.
  if (parsed.data.purchasePriceKurus !== undefined && item.type !== "external_labor") {
    return { error: "Alış fiyatı yalnız dış işçilik kaleminde güncellenebilir" }
  }

  // Parçayı arama önerisiyle YERİNDE değiştirme (#1339): `source` geldiyse
  // kalemin kimliği komple yenilenir ve ekleme ile aynı kapıdan çözülür.
  // `source` olmadan stok/BakımX/GetirBakım bağı değiştirilemez.
  const replacing = parsed.data.source !== undefined
  if (
    !replacing &&
    (parsed.data.partId !== undefined ||
      parsed.data.bakimxProductId !== undefined ||
      parsed.data.getirbakimProductId !== undefined)
  ) {
    return { error: "Parça bağı yalnız parça değiştirilirken güncellenebilir" }
  }
  let replacement: {
    source: ReplacementSource
    partId: string | null
    bakimxFields: BakimxLineItemFields | null
    getirbakimFields: GetirbakimLineItemFields | null
    catalogFields: BakimxLineItemFields | GetirbakimLineItemFields | null
  } | null = null
  if (replacing) {
    const allowed = canReplaceItemIdentity({
      type: item.type,
      source: item.source,
      hasExternalProcurement: item.externalProcurementItem != null,
    })
    if (!allowed.ok) return { error: allowed.reason }
    const identityError = replacementIdentityError(parsed.data.source!, {
      partId: parsed.data.partId ?? null,
      bakimxProductId: parsed.data.bakimxProductId ?? null,
      getirbakimProductId: parsed.data.getirbakimProductId ?? null,
      tecdocArticleId: parsed.data.tecdocArticleId ?? null,
    })
    if (identityError) return { error: identityError }
    const identity = await resolvePartIdentity(workshop, user.workshopId, order.intakeFormId, {
      type: item.type,
      partId: parsed.data.partId ?? null,
      bakimxProductId: parsed.data.bakimxProductId ?? null,
      getirbakimProductId: parsed.data.getirbakimProductId ?? null,
      sku: parsed.data.sku,
    })
    if ("error" in identity) return { error: identity.error }
    replacement = { source: parsed.data.source!, ...identity }
  }

  const currentQuantity = quantityToNumber(item.quantity)
  const effectiveQuantity = parsed.data.quantity ?? currentQuantity
  const effectiveUnit = replacement?.catalogFields?.unit ?? parsed.data.unit ?? item.unit
  const effectivePartId = replacement ? replacement.partId : item.partId
  const quantityError = validateQuantityForUnit(effectiveQuantity, effectiveUnit, effectivePartId != null)
  if (quantityError) return { error: quantityError }

  // Katalogdan (TecDoc) eklenen parçanın kimliği — parça no, marka, kategori —
  // katalog verisidir ve değiştirilemez; aksi halde satır ⓘ detayda/fiyat
  // karşılaştırmada başka bir parçayı gösterirdi. Satır `name` (görünen tanım)
  // transaction-only override'dır: fatura/PDF/özet için serbest; katalog ürün
  // kartı ve sku/marka bağı değişmez. UI sku/marka/kategoriyi salt-okunur
  // render eder; burada sunucu tarafında da zorlanır. İstisna: satır komple
  // BAŞKA bir katalog parçasıyla değiştiriliyorsa (yeni tecdocArticleId)
  // kimlik birlikte değişir.
  if (item.type === "part" && item.tecdocArticleId != null) {
    const replacingArticle =
      parsed.data.tecdocArticleId != null && parsed.data.tecdocArticleId !== item.tecdocArticleId
    // Katalogdan DOLU gelen alan değiştirilemez/silinemez; katalogda boş kalan
    // alan (bazı kayıtlarda kategori/marka gelmiyor) doldurulabilir — orada
    // bozulacak katalog verisi yok. UI da aynı kuralı uyguluyor (AttrCell).
    const overwrites = (next: string | undefined, current: string | null) =>
      next !== undefined && current != null && (next || null) !== current
    const changesIdentity =
      overwrites(parsed.data.sku, item.sku) ||
      overwrites(parsed.data.brand, item.brand) ||
      overwrites(parsed.data.category, item.category) ||
      (parsed.data.categoryId !== undefined &&
        item.categoryId != null &&
        (parsed.data.categoryId ?? null) !== item.categoryId)
    if (!replacing && !replacingArticle && changesIdentity) {
      return { error: "Katalogdan eklenen parçanın kodu, markası ve kategorisi değiştirilemez" }
    }
  }

  // Boş string gönderilen serbest-metin alanları null'a çevrilir (temizleme).
  const data: {
    name?: string
    sku?: string | null
    unit?: string | null
    quantity?: number
    unitPrice?: number | null
    purchasePriceKurus?: number | null
    note?: string | null
    supplierName?: string | null
    purchasedAt?: Date
    brand?: string | null
    category?: string | null
    categoryId?: number | null
    tecdocArticleId?: number | null
    totalPrice?: number | null
    includeVat?: boolean
    partId?: string | null
    bakimxProductId?: string | null
    getirbakimProductId?: string | null
    source?: ReplacementSource
  } = {}
  if (parsed.data.name !== undefined) data.name = parsed.data.name
  if (parsed.data.sku !== undefined) data.sku = parsed.data.sku || null
  if (parsed.data.unit !== undefined) data.unit = parsed.data.unit || null
  if (parsed.data.quantity !== undefined) data.quantity = parsed.data.quantity
  if (item.type === "external_labor") {
    // Alış değişince, hâlâ alışı izleyen satış fiyatı da güncellenir; ofisin
    // koyduğu kâra dokunulmaz (#749, bkz. external-labor-cost.ts).
    Object.assign(
      data,
      externalLaborUpdatePrices(
        { unitPrice: item.unitPrice, purchasePriceKurus: item.purchasePriceKurus },
        { unitPrice: parsed.data.unitPrice, purchasePriceKurus: parsed.data.purchasePriceKurus },
      ),
    )
  } else if (parsed.data.unitPrice !== undefined) data.unitPrice = parsed.data.unitPrice
  if (parsed.data.note !== undefined) data.note = parsed.data.note || null
  if (parsed.data.supplierName !== undefined) data.supplierName = parsed.data.supplierName || null
  if (has("purchasedAt")) {
    const purchasedAt = trDateToDate(formData.get("purchasedAt") as string)
    if (purchasedAt) data.purchasedAt = purchasedAt
  }
  if (parsed.data.brand !== undefined) data.brand = parsed.data.brand || null
  if (parsed.data.category !== undefined) data.category = parsed.data.category || null
  if (parsed.data.categoryId !== undefined) data.categoryId = parsed.data.categoryId ?? null
  if (parsed.data.tecdocArticleId !== undefined) data.tecdocArticleId = parsed.data.tecdocArticleId ?? null
  // Satır KDV'si (BAK-53) — toplamı değiştirir, bu yüzden aşağıdaki recalc
  // zaten koşuyor (kalem güncellemesi her hâlükârda ödeme durumunu yeniler).
  if (parsed.data.includeVat !== undefined) data.includeVat = parsed.data.includeVat

  // Yeni kimlik — ekleme ile aynı alan kuralları (addOrderItemAction): BakımX/
  // GetirBakım kaleminde ad/kod/marka/kategori/birim ve alış fiyatı ÜRÜNDEN
  // gelir, stok bağı ve TecDoc düğümü boştur. Satış fiyatı kullanıcı göndermediyse
  // üründen ön-dolar. `completedAt` bilerek dokunulmaz (tamamlanan kalem de
  // değiştirilebilir; değişiklik AuditLog'a yazılır).
  if (replacement) {
    const { catalogFields } = replacement
    if (catalogFields) {
      data.name = catalogFields.name
      data.sku = catalogFields.sku
      data.unit = catalogFields.unit
      data.brand = catalogFields.brand
      data.category = catalogFields.category
      if (parsed.data.unitPrice === undefined && catalogFields.unitPrice != null) {
        data.unitPrice = catalogFields.unitPrice
      }
    }
    data.categoryId = catalogFields ? null : parsed.data.categoryId ?? null
    data.tecdocArticleId = catalogFields ? null : parsed.data.tecdocArticleId ?? null
    data.partId = catalogFields ? null : replacement.partId
    data.bakimxProductId = replacement.bakimxFields?.bakimxProductId ?? null
    data.getirbakimProductId = replacement.getirbakimFields?.getirbakimProductId ?? null
    data.purchasePriceKurus = catalogFields?.purchasePriceKurus ?? null
    data.source = catalogFields ? catalogFields.source : replacement.source
    data.totalPrice = null
  }

  // Miktar veya birim fiyat değiştiyse, tekliften kopyalanmış olabilecek bayat
  // totalPrice satır totalini/genel toplamı yanlış gösterir — null'a çekip
  // unitPrice×quantity fallback'ine düşür (totals.ts ve recalc bunu kullanır).
  if (data.quantity !== undefined || data.unitPrice !== undefined) {
    data.totalPrice = null
  }

  // Satır kendi stoğumuza bağlıysa (partId + type=part) miktar farkını ya da
  // kart değişimini (eski kart iade, yeni kart ayırma) mutabık kıl.
  const newQty = parsed.data.quantity
  const nextPartId = replacement ? (data.partId ?? null) : item.partId
  const stockMoves =
    item.type === "part"
      ? replacementStockMoves({
          oldPartId: item.partId,
          newPartId: nextPartId,
          oldQty: currentQuantity,
          newQty: effectiveQuantity,
        })
      : []
  const sameCard = item.partId != null && item.partId === nextPartId

  try {
    await prisma.$transaction(async (tx) => {
      // Miktar değişiyorsa optimistik kilit (CAS): satır hâlâ okuduğumuz miktarda mı?
      // Değilse (eşzamanlı düzenleme veya çift gönderim) stok deltası bayat kalır ve
      // envanteri sessizce bozardı — reddet.
      // Parça değişiminde stok bağı da kilide girer: eşzamanlı başka bir değişim
      // eski kartı çoktan iade ettiyse ikinci iade envanteri şişirirdi.
      const guardedWhere = replacement
        ? { id: itemId, workshopId: user.workshopId, quantity: item.quantity, partId: item.partId }
        : newQty !== undefined
          ? { id: itemId, workshopId: user.workshopId, quantity: item.quantity }
          : { id: itemId, workshopId: user.workshopId }
      const updRes = await tx.serviceOrderItem.updateMany({ where: guardedWhere, data })
      if (updRes.count !== 1) {
        throw new Error("Kalem bu sırada değişti, lütfen sayfayı yenileyip tekrar deneyin")
      }

      for (const move of stockMoves) {
        if (move.direction === "reserve") {
          await reserveStockInTx(
            tx, user.workshopId, move.partId, move.amount, "work_order", itemId, user.id,
            sameCard
              ? `Araç kabul ${order.workOrderNo || ""}: miktar güncellendi (${item.name})`
              : `Araç kabul ${order.workOrderNo || ""}: parça değiştirildi (${item.name} → ${data.name ?? item.name})`,
          )
        } else {
          await returnStockInTx(
            tx, user.workshopId, move.partId, move.amount, "work_order", itemId, user.id,
            sameCard
              ? `Araç kabul ${order.workOrderNo || ""}: miktar düşürüldü (${item.name})`
              : `Araç kabul ${order.workOrderNo || ""}: parça değiştirildi, eski kart iade (${item.name})`,
          )
        }
      }

      await recalcOrderPayment(tx, orderId, user.workshopId)
    })
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Kalem güncellenemedi" }
  }

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrderItem",
    itemId,
    "order_item_updated",
    JSON.stringify({
      name: item.name,
      changes: data,
      previousQuantity: currentQuantity,
      // #1339: parça arama önerisiyle değiştirildiyse eski → yeni kimlik.
      ...(replacement
        ? {
            replaced: {
              from: {
                name: item.name,
                sku: item.sku,
                partId: item.partId,
                source: item.source,
                tecdocArticleId: item.tecdocArticleId,
                bakimxProductId: item.bakimxProductId,
                getirbakimProductId: item.getirbakimProductId,
              },
              to: {
                name: data.name ?? item.name,
                sku: data.sku !== undefined ? data.sku : item.sku,
                partId: data.partId ?? null,
                source: data.source,
                tecdocArticleId: data.tecdocArticleId ?? null,
                bakimxProductId: data.bakimxProductId ?? null,
                getirbakimProductId: data.getirbakimProductId ?? null,
              },
              completedAt: item.completedAt,
            },
          }
        : {}),
    }),
    orderId,
  )

  revalidatePath(`/orders/${orderId}`)
  revalidatePath(`/technician/orders/${orderId}`)
  return { success: true }
}

export async function updateOrderStatusAction(orderId: string, status: string) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const { user, workshop } = await requireWritableWorkshop("order.status")

  if (!isOrderStatus(status)) return { error: "Geçersiz durum" }
  if (status === "waiting_approval") assertFeature(workshop, "quotes")

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
  })
  if (!order) return { error: "Servis emri bulunamadı" }

  if (!canTransitionOrder(order.status as OrderStatus, status)) {
    return { error: "Bu durum geçişine izin verilmiyor" }
  }

  // Teslimden sonra kalemler kilitlenir, fiyat bir daha girilemez: fiyatsız kalemle
  // teslime izin verme. OTP akışı bunu zaten önce kontrol eder; burası OTP dışı
  // her yolu (doğrudan action/API çağrısı) kapatan son savunma.
  if (status === "delivered") {
    const items = await prisma.serviceOrderItem.findMany({
      where: { serviceOrderId: orderId, workshopId: user.workshopId },
      select: { id: true, name: true, unitPrice: true },
      orderBy: { createdAt: "asc" },
    })
    const unpriced = findUnpricedItems(items)
    if (unpriced.length > 0) return { error: unpricedItemsMessage(unpriced) }
  }

  // Karar bekleyen parça talebi varken emir teslime hazırlanamaz/teslim edilemez:
  // "hazır" bildirimi müşteriye giderken ya da araç çıkarken hâlâ açık bir parça
  // sorusu kalmasın (bkz. @/lib/orders/parts-request-guard).
  if (orderStatusNeedsPartsDecision(status)) {
    const requests = await prisma.partsRequest.findMany({
      where: { serviceOrderId: orderId, workshopId: user.workshopId },
      select: { partName: true, status: true, convertedAt: true, cancelledAt: true },
      orderBy: { createdAt: "asc" },
    })
    const undecided = findUndecidedPartsRequests(requests)
    if (undecided.length > 0) return { error: undecidedPartsRequestsMessage(undecided) }
  }

  // Sayaç yalnız Serviste akar: emir başka duruma geçerken açık işçilik
  // oturumları aynı transaction'da kapanır (teknisyen beklet/bitir ile aynı çekirdek).
  const closeLabor = statusClosesLaborSessions(status)
  const workshopId = user.workshopId
  const txResult = await prisma.$transaction(async (tx) => {
    await assertBranchOpenTx(tx, workshopId)
    const updated = await tx.serviceOrder.updateMany({
      where: { id: orderId, workshopId },
      data: { status },
    })
    if (updated.count === 0) return null
    if (!closeLabor) return { sessions: [] }
    const outcome = await closeOpenSessions(
      {
        listOpen: () =>
          tx.laborSession.findMany({
            where: { serviceOrderId: orderId, workshopId, endTime: null },
            select: { id: true, startTime: true },
          }),
        closeOne: async (id, data) =>
          (await tx.laborSession.updateMany({ where: { id, workshopId, endTime: null }, data })).count,
      },
      new Date(),
    )
    return { sessions: outcome.status === "closed" ? outcome.sessions : [] }
  }).catch((err: unknown) => {
    if (err instanceof BranchClosedError) return { branchClosed: err.message }
    throw err
  })
  if (txResult && "branchClosed" in txResult) return { error: txResult.branchClosed }
  if (!txResult) return { error: "Servis emri bulunamadı" }

  for (const c of txResult.sessions) {
    await AuditLogAction(
      user.workshopId,
      user.id,
      "LaborSession",
      c.sessionId,
      "labor_session_stopped",
      JSON.stringify({
        startTime: c.startTime.toISOString(),
        endTime: c.endTime.toISOString(),
        durationMinutes: c.durationMinutes,
        note: c.note,
      }),
      orderId,
    )
  }

  await AuditLogAction(user.workshopId, user.id, "ServiceOrder", orderId, `order_status_changed_to_${status}`, undefined, orderId)

  // İş emri iptal edilince açık parça talepleri de kapanır: emir kilitlendiği
  // için (isOrderLocked) tek tek karar verilebilecek bir yüzey kalmaz, talepler
  // "karar bekliyor" görünümünde sonsuza kadar asılı kalırdı.
  if (status === "cancelled") {
    const openRequests = await prisma.partsRequest.findMany({
      where: {
        serviceOrderId: orderId,
        workshopId: user.workshopId,
        convertedAt: null,
        status: { not: "cancelled" },
      },
      select: { id: true, partName: true },
    })
    if (openRequests.length > 0) {
      await prisma.partsRequest.updateMany({
        where: { id: { in: openRequests.map((r) => r.id) }, workshopId: user.workshopId },
        data: { status: "cancelled", cancelledAt: new Date(), cancelReason: ORDER_CANCELLED_REQUEST_REASON },
      })
      for (const request of openRequests) {
        await AuditLogAction(
          user.workshopId,
          user.id,
          "PartsRequest",
          request.id,
          "parts_request_cancelled",
          JSON.stringify({ orderId, partName: request.partName, reason: ORDER_CANCELLED_REQUEST_REASON }),
          orderId,
        )
      }
    }
  }

  // Intake + work order are presented as one unified flow (see work-order-detail.tsx's
  // "Sipariş" tab, which drives this action directly); keep the linked intake's
  // status mirrored so it doesn't show stale next to the order status.
  if (isIntakeStatus(status)) {
    const intake = await prisma.vehicleIntakeForm.findFirst({
      where: { id: order.intakeFormId, workshopId: user.workshopId },
    })
    if (intake && canTransitionIntake(intake.status as IntakeStatus, status)) {
      await prisma.vehicleIntakeForm.updateMany({
        where: { id: order.intakeFormId, workshopId: user.workshopId },
        data: { status },
      })
      revalidatePath(`/orders/${orderId}`)
      revalidatePath("/orders")
    }
  }

  if (status === "ready_for_delivery" && hasWorkshopFeature(workshop, "communications")) {
    try {
      const order = await prisma.serviceOrder.findFirst({
        where: { id: orderId, workshopId: user.workshopId },
        include: { intakeForm: { include: { customer: true, vehicle: true } } },
      })
      if (order?.intakeForm?.customerId) {
        await notifyWorkOrderCompleted(
          user.workshopId,
          order.intakeForm.customerId,
          order.intakeForm.vehicle?.plate || null,
          order.workOrderNo || "BX-???",
          undefined,
          undefined,
          orderId,
        )
      }
    } catch (e) {
      console.error("[notifyWorkOrderCompleted] Araç kabulü tamamlama bildirimi gönderilemedi:", e)
    }
  }

  if (
    status === "delivered" &&
    order?.paymentStatus === "unpaid" &&
    hasWorkshopFeature(workshop, "cashbox") &&
    hasWorkshopFeature(workshop, "communications")
  ) {
    try {
      const fullOrder = await prisma.serviceOrder.findFirst({
        where: { id: orderId, workshopId: user.workshopId },
        include: { intakeForm: { include: { customer: true, vehicle: true } } },
      })
      if (fullOrder?.intakeForm?.customerId && fullOrder.remainingAmount) {
        const { formatTRY } = await import("@/lib/format")
        await notifyPaymentReminder(
          user.workshopId,
          fullOrder.intakeForm.customerId,
          fullOrder.intakeForm.vehicle?.plate || null,
          formatTRY(fullOrder.remainingAmount),
          undefined,
          orderId,
        )
      }
    } catch (e) {
      console.error("[notifyPaymentReminder] Ödeme hatırlatma bildirimi gönderilemedi:", e)
    }
  }

  revalidatePath(`/orders/${orderId}`)
  revalidatePath("/orders")
  return { success: true }
}

const orderMetaSchema = z.object({
  technicianName: z.string().max(120).optional().or(z.literal("")),
  estimatedDeliveryAt: z.string().optional().or(z.literal("")),
  discountAmount: z.coerce.number().int("İndirim tutarı kuruş (tam sayı) olmalıdır").min(0).optional(), // kuruş
  taxRate: z.coerce.number().int("KDV oranı bps (tam sayı) olmalıdır").min(0).max(10000).optional(), // bps (2000 = %20)
  notes: z.string().max(2000).optional().or(z.literal("")),
})

export async function updateOrderMetaAction(orderId: string, formData: FormData) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user, workshop } = gate.value

  const raw = {
    technicianName: formData.get("technicianName") as string,
    estimatedDeliveryAt: formData.get("estimatedDeliveryAt") as string,
    discountAmount: formData.get("discountAmount") as string,
    taxRate: formData.get("taxRate") as string,
    notes: formData.get("notes") as string,
  }

  const parsed = orderMetaSchema.safeParse({
    technicianName: raw.technicianName || "",
    estimatedDeliveryAt: raw.estimatedDeliveryAt || "",
    discountAmount: raw.discountAmount ? Number(raw.discountAmount) : undefined,
    taxRate: raw.taxRate ? Number(raw.taxRate) : undefined,
    notes: raw.notes || "",
  })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (isOrderLocked(order.status)) return { error: "Teslim edilmiş veya iptal edilmiş araç kabulü düzenlenemez" }

  // `datetime-local` değeri Türkiye duvar saatidir; sunucunun TZ'si değil (#861).
  const estimatedDeliveryAt = parsed.data.estimatedDeliveryAt
    ? parseIstanbulLocalDateTime(parsed.data.estimatedDeliveryAt)
    : null
  if (parsed.data.estimatedDeliveryAt && !estimatedDeliveryAt) {
    return { error: "Geçersiz tahmini teslim tarihi" }
  }

  // Discount (kuruş) and taxRate (bps) move the order's grandTotal, so re-derive
  // payment fields in the same transaction (server authority).
  await prisma.$transaction(async (tx) => {
    await tx.serviceOrder.updateMany({
      where: { id: orderId, workshopId: user.workshopId },
      data: {
        technicianName: parsed.data.technicianName || null,
        estimatedDeliveryAt,
        discountAmount: parsed.data.discountAmount ?? null,
        taxRate: parsed.data.taxRate ?? null,
        notes: parsed.data.notes || null,
      },
    })
    await recalcOrderPayment(tx, orderId, user.workshopId)
  })

  await AuditLogAction(user.workshopId, user.id, "ServiceOrder", orderId, "order_meta_updated", undefined, orderId)

  if (estimatedDeliveryAt && hasWorkshopFeature(workshop, "appointments")) {
    try {
      await syncDeliveryToCalendar(orderId, user.workshopId)
    } catch (e) {
      console.error("[syncDeliveryToCalendar] Teslimat takvim senkronizasyonu başarısız:", e)
    }
  }

  revalidatePath(`/orders/${orderId}`)
  return { success: true }
}

/**
 * Fatura no + tarih elle girilir. `isOrderLocked` BİLEREK uygulanmaz: fatura
 * pratikte araç teslim edildikten sonra kesilir, bu yüzden teslim edilmiş iş
 * emrinde de bu iki alan yazılabilir kalır. Kalem/fiyat/fotoğraf/durum kilidi
 * aynen sürer. İptal edilmiş emir istisnadır — iş hiç yapılmadı.
 */
export async function updateOrderInvoiceAction(orderId: string, formData: FormData) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const parsed = orderInvoiceSchema.safeParse({
    invoiceNo: (formData.get("invoiceNo") as string) ?? "",
    invoiceDate: (formData.get("invoiceDate") as string) ?? "",
  })
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message || "Geçersiz fatura bilgisi" }
  }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
    select: { id: true, status: true, invoiceNo: true, invoiceDate: true },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (order.status === "cancelled") {
    return { error: "İptal edilmiş araç kabulüne fatura bilgisi girilemez" }
  }

  // Şema yalnız GG.AA.YYYY biçimine bakar; `trDateToDate` takvimde olmayan günü
  // ("31.02.2026") null döndürür, sessizce 03.03'e taşmaz. (DatePicker böyle bir
  // değer üretemez; koruma doğrudan API'ye POST eden çağrılar içindir.)
  let invoiceDate: Date | null = null
  if (parsed.data.invoiceDate) {
    invoiceDate = trDateToDate(parsed.data.invoiceDate)
    if (!invoiceDate) return { error: "Geçerli bir tarih seçiniz" }
  }

  const invoiceNo = parsed.data.invoiceNo || null

  await prisma.serviceOrder.updateMany({
    where: { id: orderId, workshopId: user.workshopId },
    data: { invoiceNo, invoiceDate },
  })

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrder",
    orderId,
    "order_invoice_updated",
    JSON.stringify({
      from: { invoiceNo: order.invoiceNo, invoiceDate: order.invoiceDate?.toISOString() ?? null },
      to: { invoiceNo, invoiceDate: invoiceDate?.toISOString() ?? null },
    }),
    orderId,
  )

  revalidatePath(`/orders/${orderId}`)
  return { success: true }
}

/**
 * Servise geliş nedeni, işin İÇERİĞİNE dair bir bilgidir: fatura alanlarının
 * aksine teslim/iptal sonrası kilitlenir. Boş string nedeni temizler.
 */
export async function updateOrderArrivalReasonAction(orderId: string, reason: string) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.edit"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  // Ayrı `if` bloğu bilinçli: tek satırlık koşulda TS `reason`'ı daraltamıyor.
  let nextReason: ArrivalReasonKey | null = null
  if (reason !== "") {
    if (!isArrivalReason(reason)) return { error: "Geçersiz geliş nedeni" }
    nextReason = reason
  }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
    select: { id: true, status: true, arrivalReason: true },
  })
  if (!order) return { error: "Servis emri bulunamadı" }
  if (isOrderLocked(order.status)) {
    return { error: "Teslim edilmiş veya iptal edilmiş araç kabulü düzenlenemez" }
  }

  await prisma.serviceOrder.updateMany({
    where: { id: orderId, workshopId: user.workshopId },
    data: { arrivalReason: nextReason },
  })

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrder",
    orderId,
    "order_arrival_reason_set",
    JSON.stringify({ from: order.arrivalReason, to: nextReason }),
    orderId,
  )

  revalidatePath(`/orders/${orderId}`)
  return { success: true }
}

/**
 * Teslim edilmiş iş emrini yeniden açar (#183 — yalnız Yönetici).
 *
 * Genel durum action'ı üzerinden YAPILMAZ: `ORDER_TRANSITIONS.delivered` bilerek
 * boş bırakıldı, teslim tek yönlü bir kapı. Geri alma ayrı bir yetenek
 * (`order.reopen`) ve ayrı bir action olarak durur ki genel durum yolunu
 * gevşetmek zorunda kalmayalım.
 *
 * Teslimden hemen önceki duruma dönülür (`ready_for_delivery`): araç geri
 * geldiğinde iş oradan devam eder. Tahsilat, paylaşım linki ve onay kayıtlarına
 * DOKUNULMAZ — para ve müşteri onayı geçmişi geriye alınmaz.
 */
export async function reopenDeliveredOrderAction(orderId: string, reason: string) {
  const { requireWritableWorkshop } = await import("@/lib/auth")
  const gate = await resolveGate(() => requireWritableWorkshop("order.reopen"))
  if (!gate.ok) return gate.result
  const { user } = gate.value

  const justification = reason.trim()
  if (justification.length < 5) {
    return { error: "Yeniden açma gerekçesi en az 5 karakter olmalıdır" }
  }

  const order = await prisma.serviceOrder.findFirst({
    where: { id: orderId, workshopId: user.workshopId },
    select: { id: true, status: true, intakeFormId: true },
  })
  if (!order) return { error: "Araç kabulü bulunamadı" }
  if (order.status !== "delivered") {
    return { error: "Yalnız teslim edilmiş araç kabulü yeniden açılabilir" }
  }

  try {
    await prisma.$transaction(async (tx) => {
      await assertBranchOpenTx(tx, user.workshopId)
      await tx.serviceOrder.updateMany({
        where: { id: orderId, workshopId: user.workshopId, status: "delivered" },
        data: { status: "ready_for_delivery" },
      })
      await tx.vehicleIntakeForm.updateMany({
        where: { id: order.intakeFormId, workshopId: user.workshopId, status: "delivered" },
        data: { status: "ready_for_delivery" },
      })
    })
  } catch (err) {
    if (err instanceof BranchClosedError) return { error: err.message }
    throw err
  }

  await AuditLogAction(
    user.workshopId,
    user.id,
    "ServiceOrder",
    orderId,
    "order_reopened",
    JSON.stringify({ reason: justification, from: "delivered", to: "ready_for_delivery" }),
    orderId,
  )

  await addTimelineEvent({
    workshopId: user.workshopId,
    intakeFormId: order.intakeFormId,
    eventType: "order_reopened",
    description: "Araç kabulü yeniden açıldı",
  })

  revalidatePath(`/orders/${orderId}`)
  revalidatePath("/orders")
  return { success: true }
}
