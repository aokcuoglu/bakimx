import { recordMarketingConversion } from "@/lib/marketing-conversion-outbox"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { addPeriod, periodStartFrom } from "@/lib/billing/period"
import { createCommissionDraftForBillingOrderTx } from "@/lib/sales/commission"
import { getSeatLimit } from "@/lib/plan"
import { activateAddonOrder, applyAddonEntitlementsTx } from "@/lib/billing/activate-addon"
import { applyDueAddonCancellationsTx } from "@/lib/billing/apply-addon-cancellations"
import { getOrderAmountSplit, parseAddonOrderLines } from "@/lib/billing/addon-pricing"
import { createBillingTaxSnapshot } from "@/lib/billing/tax"
import { syncBranchPlanIfAccountTx } from "@/lib/billing/branch-plan-sync"
import { selectSeatAdjustment } from "@/lib/billing/seat-adjustment"
import { lockAccountOfWorkshopTx } from "@/lib/billing/account-lock"
import { getOrderAddedBranchSlots, renewedPaidBranchSlots } from "@/lib/billing/branch-slots"
import { syncMembershipActive } from "@/lib/membership"

export type SeatAdjustmentResult = {
  limit: number
  deactivatedUsers: number
  deactivatedTechnicians: number
  revokedInvites: number
}
type Result = { ok: true; seatAdjustment: SeatAdjustmentResult } | { ok: false; error: string }

export type ActivateBillingOrderOpts = {
  /** Who triggered the confirmation — recorded in the audit metadata so admin
   *  manual-confirms and automated payment callbacks stay distinguishable. */
  actor: "admin" | "payment"
  /** Stored on BillingOrder.confirmedByEmail — admin's email for manual
   *  confirms, a fixed provider label (e.g. "tami") for payment callbacks. */
  confirmedByEmail: string
  /** Admin user id for the audit log actor. Absent for the payment path —
   *  AuditLogAction accepts an undefined actor (see calendar/sync.ts). */
  actorUserId?: string | null
}

/** Confirm a pending havale/payment: activate the plan + set the paid period.
 *  Doubles as approval for public direct-purchase workshops. Shared by the
 *  admin manual-confirm action and the TAMI payment callback — both actors
 *  run the exact same transactional claim-guard + workshop update. */
export async function activateBillingOrder(
  orderId: string,
  opts: ActivateBillingOrderOpts
): Promise<Result> {
  if (!orderId) return { ok: false, error: "Sipariş seçilmedi." }

  const order = await prisma.billingOrder.findUnique({ where: { id: orderId } })
  if (!order) return { ok: false, error: "Sipariş bulunamadı." }
  if (order.status !== "pending_payment") return { ok: false, error: "Bu sipariş zaten işlenmiş." }
  // #829: ek özellik siparişi paketi/dönemi değiştirmez; ayrı etkinleştirme yolu.
  if (order.type === "addon") return activateAddonOrder(order, opts)
  // #782: ücretsiz paket yok. Kampanyadan kalmış bekleyen bir Lite siparişi
  // onaylanarak yeni bir süresiz Lite hesabı açılamaz. Etkin eski Lite
  // atölyelerinin hakkı (liteFreeGrantedAt) bu yoldan değişmez.
  if (order.planTier === "lite") return { ok: false, error: "Lite paketi artık satışta değil; bu sipariş etkinleştirilemez." }

  const workshop = await prisma.workshop.findUnique({
    where: { id: order.workshopId },
    select: { currentPeriodEnd: true, planTier: true, extraSeats: true },
  })
  const now = new Date()
  // Renewal extends from the current period end (no lost days); package changes
  // and new purchases start a fresh period now (changes were proration-credited).
  const periodStart =
    order.type === "renewal" ? periodStartFrom(workshop?.currentPeriodEnd ?? null, now) : now
  const periodEnd = addPeriod(periodStart, order.billingCycle)

  const addonLines = parseAddonOrderLines(order.addonLines)
  const split = getOrderAmountSplit(order)
  // #1121: ilk satın almada (deneme / dönemi bitmiş hesap) seçilen ek şube adedi
  // siparişin `billingSnapshot`'ında işaretlidir; sipariş tipinden bağımsız uygulanır
  // (dönemi bitmiş aynı paket "renewal" olarak açılır). Kalem adedini aşamaz.
  const branchLine = addonLines.find((l) => l.key === "multiBranch")
  const addedBranchSlots = branchLine ? Math.min(branchLine.quantity, getOrderAddedBranchSlots(order.billingSnapshot)) : 0
  let slotsClamped = false

  let seatAdjustment: SeatAdjustmentResult = {
    limit: getSeatLimit(order.planTier, workshop?.extraSeats ?? 0),
    deactivatedUsers: 0,
    deactivatedTechnicians: 0,
    revokedInvites: 0,
  }
  try {
    await prisma.$transaction(async (tx) => {
      await lockAccountOfWorkshopTx(tx, order.workshopId)
      const claimed = await tx.billingOrder.updateMany({
        where: { id: order.id, status: "pending_payment" },
        data: {
          status: "confirmed",
          confirmedAt: now,
          confirmedByEmail: opts.confirmedByEmail,
          periodStart,
          periodEnd,
        },
      })
      if (claimed.count === 0) {
        // Another confirm already processed this order — abort the whole tx.
        throw new Error("ALREADY_PROCESSED")
      }
      // #1052: vadesi gelmiş dönem sonu iptalleri, dönem uzamadan ÖNCE kapanır (geç
      // yenileme). Erken yenilemede `effectiveAt` henüz gelmemiştir; özellik o ana
      // kadar açık kalır ve cron kapatır. Paket kendisi hiçbir ek özelliği kaldırmaz.
      await applyDueAddonCancellationsTx(tx, order.workshopId, now)
      const nowForSeats = new Date()
      const [activeUsers, pendingInvites] = await Promise.all([
        tx.user.findMany({
          where: { workshopId: order.workshopId, isActive: true },
          select: { id: true, role: true, createdAt: true, technicianId: true },
        }),
        tx.invite.findMany({
          where: {
            workshopId: order.workshopId,
            status: "pending",
            expiresAt: { gt: nowForSeats },
          },
          select: { id: true, createdAt: true },
        }),
      ])
      const selection = selectSeatAdjustment(activeUsers, pendingInvites, seatAdjustment.limit)
      if (selection.deactivatedUserIds.length > 0) {
        await tx.user.updateMany({
          where: { id: { in: selection.deactivatedUserIds }, workshopId: order.workshopId },
          data: { isActive: false },
        })
        await syncMembershipActive(tx, {
          userIds: selection.deactivatedUserIds,
          workshopId: order.workshopId,
          isActive: false,
        })
      }
      if (selection.revokedInviteIds.length > 0) {
        await tx.invite.updateMany({
          where: { id: { in: selection.revokedInviteIds }, workshopId: order.workshopId },
          data: { status: "revoked" },
        })
      }
      let deactivatedTechnicians = 0
      if (selection.technicianIdsToReview.length > 0) {
        const technicianUpdate = await tx.technician.updateMany({
          where: {
            id: { in: selection.technicianIdsToReview },
            workshopId: order.workshopId,
            linkedUsers: { none: { isActive: true } },
          },
          data: { isActive: false },
        })
        deactivatedTechnicians = technicianUpdate.count
      }
      seatAdjustment = {
        ...seatAdjustment,
        deactivatedUsers: selection.deactivatedUserIds.length,
        deactivatedTechnicians,
        revokedInvites: selection.revokedInviteIds.length,
      }
      await tx.workshop.update({
        where: { id: order.workshopId },
        data: {
          // `addons` burada yazılmaz (#827): paket hiçbir ek özelliği kaldırmaz;
          // yalnız siparişin tahsil ettiği kalemler aşağıda yeniden uygulanır (#1049).
          planTier: order.planTier,
          billingCycle: order.billingCycle,
          subscriptionStatus: "active",
          approvalStatus: "approved",
          currentPeriodEnd: periodEnd,
          requestedPlanTier: null,
          planRequestedAt: null,
        },
      })
      // #1050: dönem hesaba aittir; şubeler paket alanlarını yazım anında devralır.
      // Eski şube siparişi (hesap olmayan atölye) fan-out yapmaz.
      await syncBranchPlanIfAccountTx(tx, order.workshopId)
      if (addonLines.length > 0) {
        // Satır kilitli: paidAddons'u kilit altında taze oku (eşzamanlı ek özellik aktivasyonu).
        const account = await tx.workshop.findUnique({
          where: { id: order.workshopId },
          select: { id: true, organizationId: true, paidAddons: true },
        })
        if (!account) throw new Error("WORKSHOP_MISSING")
        // #1121: siparişte işaretli eklenen hak (`addedBranchSlots`) tanımlı limite eklenir;
        // işaretsiz paket siparişi (yenileme / yükseltme) hak eklemez, delta 0'dır (#1087).
        slotsClamped = (
          await applyAddonEntitlementsTx(tx, account, addonLines.map((l) => l.key), { branchSlotsDelta: addedBranchSlots })
        ).slotsClamped
        // Ücretli hak sayısı ödenen kalem adedine eşitlenir, kilit altındaki TAZE limiti
        // aşmadan: eklenen hak yukarıda limite yazıldı; bu arada admin limiti ya da ek
        // özelliği değiştirdiyse yine taze limit esas alınır (#1087).
        if (branchLine) {
          const slots = await tx.workshop.findUnique({
            where: { id: account.id },
            select: { extraBranchSlots: true, paidBranchSlots: true, addonCancellations: true },
          })
          if (!slots) throw new Error("WORKSHOP_MISSING")
          // #1122: bekleyen ek şube iptali varken yenileme kalemi ücretli hak eksi iptal
          // adedidir; iptal edilecek hak dönem sonunda uygulanana kadar ücretli sayılmaya
          // devam eder, yoksa aynı hak iki kez düşerdi.
          await tx.workshop.update({
            where: { id: account.id },
            data: { paidBranchSlots: renewedPaidBranchSlots({ ...slots, paidQuantity: branchLine.quantity }) },
          })
        }
      }
      if (order.amountMinor > 0 && ["new_purchase", "upgrade"].includes(order.type)) {
        await recordMarketingConversion(tx, { name: "paid_subscription_confirmed", workshopId: order.workshopId, key: order.id, payload: { plan_tier: order.planTier, billing_cycle: order.billingCycle } })
      }
      await createCommissionDraftForBillingOrderTx(
        tx,
        // Hakediş tabanı yalnız paket payıdır; ek özellik tahsilatı komisyon doğurmaz.
        addonLines.length > 0
          ? { ...order, commissionBaseNetMinor: createBillingTaxSnapshot(split.packageAmountMinor).netAmountMinor }
          : order,
        workshop?.planTier ?? null,
        { userId: opts.actorUserId, label: opts.confirmedByEmail },
      )
    })
  } catch (err) {
    if (err instanceof Error && err.message === "ALREADY_PROCESSED") {
      return { ok: false, error: "Bu sipariş zaten işlenmiş." }
    }
    console.error("[activateBillingOrder] failed:", err instanceof Error ? err.message : err)
    return { ok: false, error: "İşlem başarısız. Lütfen tekrar deneyin." }
  }

  await AuditLogAction(
    order.workshopId,
    opts.actorUserId ?? undefined,
    "BillingOrder",
    order.id,
    "billing_order_confirmed",
    JSON.stringify({
      tier: order.planTier,
      cycle: order.billingCycle,
      amountMinor: order.amountMinor,
      actor: opts.actor,
      seatAdjustment,
      addedBranchSlots,
      slotsClamped,
    })
  )
  if (
    seatAdjustment.deactivatedUsers > 0 ||
    seatAdjustment.deactivatedTechnicians > 0 ||
    seatAdjustment.revokedInvites > 0
  ) {
    await AuditLogAction(
      order.workshopId,
      opts.actorUserId ?? undefined,
      "Workshop",
      order.workshopId,
      "plan_seat_limit_applied",
      JSON.stringify({ tier: order.planTier, ...seatAdjustment }),
    )
  }
  return { ok: true, seatAdjustment }
}
