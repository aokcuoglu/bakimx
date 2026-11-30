import "server-only"

import { prisma } from "@/lib/db"
import { resolveBillingAccount, type BillingAccount } from "@/lib/billing/account"
import { isAddonPeriodOpen } from "@/lib/billing/addon-pricing"
import {
  currentPaidBranchSlots,
  evaluateBranchSlots,
  maxPurchasableBranchSlots,
  pendingBranchSlotCancellation,
  pendingBranchSlotCancelNotice,
  type BranchSlotCancelNotice,
  type BranchSlotsState,
} from "@/lib/billing/branch-slots"

export type BranchSlotUsage = BranchSlotsState & {
  isAccountWorkshop: boolean
  hasPaidPeriod: boolean
  /** Hesaptaki ücretli hak sayısı (`currentPaidBranchSlots`); dönem sonu iptali düşülmemiş. */
  paid: number
  /** Dönem sonunda kapanacak ücretli hak (#1122); limit ve `remaining` bunu zaten düşmüş sayar. */
  pendingCancel: number
  /** Bekleyen iptalin ayrıntısı (#1175): adet, tarih, bugün geri alınabilir mi; yoksa `null`. */
  pendingCancelNotice: BranchSlotCancelNotice | null
  /** Tanımlı (admin/eski) ücretsiz haklar = limit - ücretli. */
  granted: number
  /** Bugün en fazla kaç hak daha alınabilir (tavan 20). */
  maxPurchasable: number
}

/**
 * Hesabın şube hakkı durumu. Kullanım hesap atölyesinin organizasyonundaki müşteri
 * atölyesi sayısından, limit ve ücretli kısım HESAP atölyesi satırından okunur —
 * şubede bakılan değerler ana şubeyle aynıdır. İstemci id'si almaz.
 */
export async function getBranchSlotUsage(
  workshop: { id: string; organizationId: string | null },
  resolved?: BillingAccount,
): Promise<BranchSlotUsage> {
  const account = resolved ?? (await resolveBillingAccount(workshop))
  const row = await prisma.workshop.findUnique({
    where: { id: account.accountWorkshopId },
    select: {
      addons: true,
      extraBranchSlots: true,
      paidBranchSlots: true,
      addonCancellations: true,
      subscriptionStatus: true,
      currentPeriodEnd: true,
    },
  })
  const extra = row?.extraBranchSlots ?? 0
  const paid = row ? currentPaidBranchSlots(row) : 0
  const pendingCancel = row ? pendingBranchSlotCancellation(row) : 0
  const pendingCancelNotice = row
    ? pendingBranchSlotCancelNotice({ isAccountWorkshop: account.isAccountWorkshop, ...row, now: new Date() })
    : null
  const state = evaluateBranchSlots({
    customerWorkshopCount: account.openWorkshopIds.length,
    extraBranchSlots: extra,
    isTrialing: row?.subscriptionStatus === "trialing",
    pendingCancelledSlots: pendingCancel,
  })
  return {
    ...state,
    isAccountWorkshop: account.isAccountWorkshop,
    hasPaidPeriod: isAddonPeriodOpen(row ?? null, new Date()),
    paid,
    pendingCancel,
    pendingCancelNotice,
    // Tanımlı haklar ham limitten (iptal düşülmeden) hesaplanır: iptal yalnız ücretliyi kapatır.
    granted: Math.max(0, extra - paid),
    maxPurchasable: maxPurchasableBranchSlots(extra),
  }
}
