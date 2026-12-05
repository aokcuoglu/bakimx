import { getAppData } from "@/app/(app)/data"
import { actorCan } from "@/lib/roles"
import { AppShell } from "@/components/layout/app-shell"
import { prisma } from "@/lib/db"
import { notFound } from "next/navigation"
import { WorkOrderDetail } from "@/components/orders/work-order-detail"
import { userDisplayName } from "@/lib/format"
import { formatWorkOrderNo } from "@/lib/work-order-number"
import { calculateOrderTotals } from "@/lib/totals"
import { computeRemainingAmount, orderDisplayPaymentStatus, orderPaidKurus } from "@/lib/cashbox/status"
import { isCollectionLockedForOrder } from "@/lib/status-transitions"
import { getAssignableTechnicians } from "@/lib/technician/queries"
import { getOrderActivity } from "@/lib/orders/activity"
import { getLaborCatalog } from "@/lib/labor/queries"
import { VISIBLE_PHOTO } from "@/lib/intake/photo-visibility"
import { ACTIVE_CHECKLIST_ITEM } from "@/lib/technician/checklist-visibility"
import { currentWorkOrderCustomer } from "@/lib/orders/current-customer"
import { quantityToNumber } from "@/lib/orders/quantity"
import { procurementShippingKurus } from "@/lib/external-procurement/presentation"
import { GATED_FEATURES, getPlanState, hasFeature } from "@/lib/plan"

export const metadata = { title: "Araç Kabul Detayı" }

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  // Liste ekranındaki "Düzenle" aksiyonu buraya ?edit=1 ile gelir. Eski
  // `?tab=` bağlantıları ve bölüm gezinmesi (`#bölüm`) istemcidedir, sunucu
  // okumaz; ?edit= bölüme gidilince istemcide adresten düşer.
  searchParams: Promise<{ edit?: string; returnTo?: string }>
}) {
  const { id } = await params
  const sp = await searchParams
  const editInitially = sp.edit === "1"
  const { user, workshop } = await getAppData()
  const plan = workshop ? getPlanState(workshop) : null
  const enabledFeatures = GATED_FEATURES.filter((feature) =>
    hasFeature(plan?.accessTier ?? "lite", feature),
  )
  const canCashbox = enabledFeatures.includes("cashbox")
  const canTeam = enabledFeatures.includes("team")
  const canUseInventory = enabledFeatures.includes("partsInventory")
  const order = await prisma.serviceOrder.findFirst({
    where: { id, workshopId: user.workshopId },
    include: {
      intakeForm: {
        include: {
          customer: true,
          vehicle: { include: { customer: true } },
          damageMarks: { where: { deletedAt: null }, orderBy: { number: "asc" }, include: { photos: { where: { photo: { deletedAt: null, serviceOrderItemId: null } }, select: { photoId: true } } } },
          photos: {
            // Dış alım fotoğrafları buradaki genel foto galerisine girmez; parça
            // kaleminin satın-alma modalından (items.photos) erişilir.
            where: { serviceOrderItemId: null, ...VISIBLE_PHOTO },
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              type: true,
              phase: true,
              label: true,
              required: true,
              fileUrl: true,
              fileName: true,
              mimeType: true,
              sizeBytes: true,
              storageProvider: true,
              note: true,
            },
          },
          approvals: { orderBy: { createdAt: "desc" }, take: 1 },
          // Panel devre dışı linki de görmeli (yeniden etkinleştirme); herkese açık sayfa isActive'i kendisi denetler.
          shareLinks: { take: 1, orderBy: { createdAt: "desc" } },
        },
      },
      items: {
        orderBy: { createdAt: "asc" },
        include: {
          // Dış alım (source=purchase) kalemine bağlı parça-kutusu fotoğrafı + alan teknisyen.
          photos: { where: VISIBLE_PHOTO, select: { id: true } },
          purchasedBy: { select: { fullName: true } },
          externalProcurementItem: { include: { externalProcurementOrder: { select: { id: true, partnerStatus: true, cancellationRequestedAt: true, cancellationCode: true, bindingNetKurus: true, bindingVatKurus: true, bindingGrossKurus: true } } } },
        },
      },
      assignedTechnician: { select: { id: true, fullName: true, role: true } },
      partsRequests: {
        orderBy: { createdAt: "desc" },
        include: { requestedBy: { select: { fullName: true } } },
      },
      // Teknisyen sekmesi (salt okunur) — düzenleme teknisyen panelinde kalır.
      // Bu iş emrinden çıkarılan maddeler burada da görünmez.
      checklistItems: { where: ACTIVE_CHECKLIST_ITEM, orderBy: { sortOrder: "asc" } },
      laborSessions: {
        orderBy: { startTime: "desc" },
        include: {
          // BAK-138: "elle düzeltildi · kim" izi. `select` yerine `include`
          // çünkü kaydın diğer alanları da gerekiyor.
          editedByUser: { select: { firstName: true, lastName: true, email: true, username: true } },
        },
      },
      internalNotes: { orderBy: { createdAt: "desc" }, include: { author: { select: { fullName: true } } } },
    },
  })

  if (!order) notFound()

  const totals = calculateOrderTotals(order.items, {
    discountAmount: order.discountAmount,
    taxRate: order.taxRate,
  })

  const collections = canCashbox
    ? await prisma.collectionPayment.findMany({
        where: { serviceOrderId: id, workshopId: user.workshopId, status: { in: ["completed", "cancelled"] } },
        orderBy: { paymentDate: "desc" },
      })
    : []

  const totalPaid = collections.filter(c => c.status === "completed").reduce((sum, c) => sum + c.amount, 0)
  // Tek kaynak (#912): kasa açıkken defter, değilse `paidAmount` önbelleği.
  const paidAmount = orderPaidKurus({
    ledgerLoaded: canCashbox,
    completedTotalKurus: totalPaid,
    cachedPaidKurus: order.paidAmount,
  })
  const remainingAmount = computeRemainingAmount(totals.grandTotal, paidAmount)
  // Hap da aynı sayılardan (#912): "Kalan ₺0" yanında önbellekten "Kısmi" yazmasın.
  const paymentStatus = orderDisplayPaymentStatus({
    ledgerLoaded: canCashbox,
    grandTotalKurus: totals.grandTotal,
    paidKurus: paidAmount,
    cachedStatus: order.paymentStatus,
  })
  // Tahsilat kilidi sunucudaki kapıyla (createCollectionAction) AYNI girdiden:
  // önbellekteki ödeme durumu. Türetilmiş durumdan beslenseydi ayrıştıkları
  // nadir kayıtta düğme görünür, sunucu reddederdi (ya da tersi).
  const collectionsLocked =
    order.status === "cancelled" || isCollectionLockedForOrder(order.status, order.paymentStatus)

  const intakeForm = order.intakeForm
  const currentCustomer = currentWorkOrderCustomer(intakeForm)

  // "Sipariş" sekmesindeki iş emri yönetim kartlarının beklediği düz veri.
  const safeOrder = {
    id: order.id,
    workOrderNo: formatWorkOrderNo(order),
    status: order.status,
    paymentStatus,
    collectionsLocked,
    technicianName: order.technicianName,
    assignedTechnicianId: order.assignedTechnicianId,
    assignedTechnicianName: order.assignedTechnician?.fullName || null,
    assignedAt: order.assignedAt ? order.assignedAt.toISOString() : null,
    completedAt: order.completedAt ? order.completedAt.toISOString() : null,
    estimatedDeliveryAt: order.estimatedDeliveryAt ? order.estimatedDeliveryAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
    notes: order.notes,
    invoiceNo: order.invoiceNo,
    invoiceDate: order.invoiceDate ? order.invoiceDate.toISOString() : null,
    arrivalReason: order.arrivalReason,
    discountAmount: order.discountAmount,
    taxRate: order.taxRate,
    totals: {
      partsTotal: totals.partsTotal,
      laborTotal: totals.laborTotal,
      externalLaborTotal: totals.externalLaborTotal,
      subtotal: totals.subtotal,
      taxableSubtotal: totals.taxableSubtotal,
      discountAmount: totals.discountAmount,
      taxAmount: totals.taxAmount,
      grandTotal: totals.grandTotal,
      hasAnyPrice: totals.hasAnyPrice,
      partsCount: totals.partsCount,
      laborCount: totals.laborCount,
      externalLaborCount: totals.externalLaborCount,
    },
    items: order.items.map((i) => ({
      id: i.id,
      type: i.type,
      name: i.name,
      sku: i.sku,
      unit: i.unit,
      hasStockLink: i.partId != null,
      quantity: quantityToNumber(i.quantity),
      unitPrice: i.unitPrice,
      totalPrice: i.totalPrice,
      // BAK-53 — satır KDV'ye tabi mi. DTO'da TAŞINMAK ZORUNDA: düzenleyici bu
      // alandan hem kutuyu hem satırın KDV'li/KDV'siz gösterimini kuruyor.
      // Taşınmazsa sunucu değeri yazar ama refresh'te kutu eski hâline döner.
      includeVat: i.includeVat,
      note: i.note,
      brand: i.brand,
      category: i.category,
      categoryId: i.categoryId,
      // Katalogdan seçilmiş kalemlerde dolu → satırda "Parça detayı" (ⓘ) açar.
      tecdocArticleId: i.tecdocArticleId,
      // BakımX kaleminde dolu → sku/marka/kategori katalog kimliği (ad serbest).
      bakimxProductId: i.bakimxProductId,
      getirbakimProductId: i.getirbakimProductId,
      source: i.source,
      purchasePriceKurus: i.purchasePriceKurus,
      supplierName: i.supplierName,
      supplierId: i.supplierId,
      purchasedAt: i.purchasedAt ? i.purchasedAt.toISOString() : null,
      purchasedByName: i.purchasedBy?.fullName ?? null,
      purchasePhotoId: i.photos[0]?.id ?? null,
      completedAt: i.completedAt ? i.completedAt.toISOString() : null,
      externalProcurement: i.externalProcurementItem ? {
        id: i.externalProcurementItem.externalProcurementOrder.id,
        status: i.externalProcurementItem.externalProcurementOrder.partnerStatus,
        cancellationRequestedAt: i.externalProcurementItem.externalProcurementOrder.cancellationRequestedAt?.toISOString() ?? null,
        cancellationCode: i.externalProcurementItem.externalProcurementOrder.cancellationCode,
        grossKurus: i.externalProcurementItem.externalProcurementOrder.bindingGrossKurus,
        shippingKurus: procurementShippingKurus(i.externalProcurementItem.externalProcurementOrder),
      } : null,
    })),
    partsRequests: order.partsRequests.map((p) => ({
      id: p.id,
      type: p.type,
      partName: p.partName,
      partSku: p.partSku,
      brand: p.brand,
      tecdocArticleId: p.tecdocArticleId,
      quantity: p.quantity,
      note: p.note,
      status: p.status,
      createdAt: p.createdAt.toISOString(),
      requestedByName: p.requestedBy?.fullName ?? null,
      convertedAt: p.convertedAt ? p.convertedAt.toISOString() : null,
      cancelledAt: p.cancelledAt ? p.cancelledAt.toISOString() : null,
      cancelReason: p.cancelReason,
      supplierName: p.supplierName,
      estimatedPriceKurus: p.estimatedPriceKurus,
    })),
    checklistItems: order.checklistItems.map((c) => ({
      id: c.id,
      category: c.category,
      description: c.description,
      isCompleted: c.isCompleted,
      isRequired: c.isRequired,
      completedAt: c.completedAt ? c.completedAt.toISOString() : null,
      note: c.note,
    })),
    laborSessions: order.laborSessions.map((l) => ({
      id: l.id,
      startTime: l.startTime.toISOString(),
      endTime: l.endTime ? l.endTime.toISOString() : null,
      durationMinutes: l.durationMinutes,
      note: l.note,
      editedAt: l.editedAt ? l.editedAt.toISOString() : null,
      editedByName: userDisplayName(l.editedByUser),
    })),
    internalNotes: order.internalNotes.map((n) => ({
      id: n.id,
      content: n.content,
      isPinned: n.isPinned,
      createdAt: n.createdAt.toISOString(),
      authorName: n.author?.fullName ?? null,
    })),
    customer: {
      id: currentCustomer.id,
      firstName: currentCustomer.firstName,
      lastName: currentCustomer.lastName,
      fullName: currentCustomer.fullName,
      companyName: currentCustomer.companyName,
      contactName: currentCustomer.contactName,
      type: currentCustomer.type,
      phone: currentCustomer.phone,
      email: currentCustomer.email,
    },
    vehicle: {
      id: intakeForm.vehicle.id,
      plate: intakeForm.vehicle.plate,
      brand: intakeForm.vehicle.brand,
      model: intakeForm.vehicle.model,
      modelYear: intakeForm.vehicle.modelYear,
      mileage: intakeForm.vehicle.mileage,
      vin: intakeForm.vehicle.vin,
      catalogVehicleTypeId: intakeForm.vehicle.catalogVehicleTypeId,
      // Ruhsat ipuçları — "VIN'den bağla" resolver'ının doğru motor varyantını
      // otomatik seçmesi için gönderilir (yoksa kullanıcı listeden seçer).
      engineDisplacement: intakeForm.vehicle.engineDisplacement,
      enginePower: intakeForm.vehicle.enginePower,
      fuelType: intakeForm.vehicle.fuelType,
      firstRegistrationDate: intakeForm.vehicle.firstRegistrationDate,
    },
    intake: {
      id: intakeForm.id,
      status: intakeForm.status,
      mileageAtIntake: intakeForm.mileageAtIntake,
      fuelLevelAtIntake: intakeForm.fuelLevelAtIntake,
      customerComplaint: intakeForm.customerComplaint,
      internalNote: intakeForm.internalNote,
      droppedOffByName: intakeForm.droppedOffByName,
      droppedOffByPhone: intakeForm.droppedOffByPhone,
      pickedUpByName: intakeForm.pickedUpByName,
      pickedUpByPhone: intakeForm.pickedUpByPhone,
      createdAt: intakeForm.createdAt.toISOString(),
      approvedAt: intakeForm.approvedAt ? intakeForm.approvedAt.toISOString() : null,
      shareToken: intakeForm.shareLinks[0]?.isActive ? intakeForm.shareLinks[0].token : null,
    },
    paidAmount,
    remainingAmount,
    collectionHistory: collections.map((c) => ({
      id: c.id,
      amount: c.amount,
      method: c.method,
      status: c.status,
      paymentDate: c.paymentDate.toISOString(),
      referenceNo: c.referenceNo,
      note: c.note,
      cancellationReason: c.cancellationReason,
    })),
  }

  // Intake tabanlı sekmelerin (Bilgiler/Özet/Fotoğraflar/Hasar/Paylaşım)
  // beklediği iç içe kabul verisi.
  const intakeProp = {
    id: intakeForm.id,
    status: intakeForm.status,
    mileageAtIntake: intakeForm.mileageAtIntake,
    fuelLevelAtIntake: intakeForm.fuelLevelAtIntake,
    customerComplaint: intakeForm.customerComplaint,
    internalNote: intakeForm.internalNote,
    approvedAt: intakeForm.approvedAt,
    createdAt: intakeForm.createdAt,
    customer: {
      id: currentCustomer.id,
      firstName: currentCustomer.firstName,
      lastName: currentCustomer.lastName,
      fullName: currentCustomer.fullName,
      companyName: currentCustomer.companyName,
      contactName: currentCustomer.contactName,
      type: currentCustomer.type,
      phone: currentCustomer.phone,
      email: currentCustomer.email,
    },
    vehicle: {
      id: intakeForm.vehicle.id,
      plate: intakeForm.vehicle.plate,
      brand: intakeForm.vehicle.brand,
      model: intakeForm.vehicle.model,
      modelYear: intakeForm.vehicle.modelYear,
      mileage: intakeForm.vehicle.mileage,
      vin: intakeForm.vehicle.vin,
    },
    photos: intakeForm.photos,
    bodyType: intakeForm.bodyType,
    inspectionStatus: intakeForm.inspectionStatus,
    inspectedAt: intakeForm.inspectedAt,
    damageMarks: intakeForm.damageMarks.map((d) => ({
      number: d.number,
      photoIds: d.photos.map(p => p.photoId),
      id: d.id,
      zone: d.zone,
      damageType: d.damageType,
      severity: d.severity,
      note: d.note,
    })),
    approvals: intakeForm.approvals.map((a) => ({
      id: a.id,
      status: a.status,
      createdAt: a.createdAt,
    })),
    shareLinks: intakeForm.shareLinks.map((s) => ({ id: s.id, token: s.token, isActive: s.isActive })),
    order: {
      id: order.id,
      status: order.status,
      paymentStatus,
      items: order.items.map((i) => ({
        id: i.id,
        type: i.type,
        name: i.name,
        quantity: quantityToNumber(i.quantity),
        unitPrice: i.unitPrice,
        totalPrice: i.totalPrice,
        note: i.note,
      })),
    },
  }

  const technicians = canTeam ? await getAssignableTechnicians(user.workshopId) : []

  const activity = await getOrderActivity({
    workshopId: user.workshopId,
    orderId: order.id,
    intakeFormId: intakeForm.id,
  })

  const laborCatalog = canUseInventory
    ? await getLaborCatalog(user.workshopId, { activeOnly: true })
    : []

  // #1070 — ofiste dış alım parça: planda `procurement` + `parts.purchase` yetkisi.
  // `addPurchaseItemAction` (`requireWritableFeatureWorkshop("parts.purchase",
  // "procurement")`) ile aynı iki kapı; görünen seçenek yetki hatasına götürmez.
  const canPurchase = enabledFeatures.includes("procurement") && actorCan(user, "parts.purchase")
  const suppliers = canPurchase
    ? await prisma.supplier.findMany({
        where: { workshopId: user.workshopId, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : []

  return (
    <AppShell
      workshopName={workshop?.name}
      pageTitle={`Araç Kabul ${safeOrder.workOrderNo}`}
    >
      <WorkOrderDetail
        intake={intakeProp}
        order={safeOrder}
        technicians={technicians}
        activity={activity}
        editInitially={editInitially}
        returnTo={sp.returnTo}
        laborCatalog={laborCatalog}
        enabledFeatures={enabledFeatures}
        currentTier={plan?.tier ?? "lite"}
        canReopen={actorCan(user, "order.reopen")}
        canEditInfo={actorCan(user, "order.edit")}
        canPurchase={canPurchase}
        canSendReminder={actorCan(user, "cashbox.manage")}
        canCollect={actorCan(user, "cashbox.manage")}
        canToggleShare={actorCan(user, "order.status")}
        suppliers={suppliers}
      />
    </AppShell>
  )
}
