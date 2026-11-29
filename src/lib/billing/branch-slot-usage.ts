import "server-only"

import { prisma } from "@/lib/db"
import { resolveBillingAccount, type BillingAccount } from "@/lib/billing/account"
import { isAddonPeriodOpen } from "@/lib/billing/addon-pricing"
import {
  effectivePaidBranchSlots,
  evaluateBranchSlots,
  maxPurchasableBranchSlots,
  type BranchSlotsState,
} from "@/lib/billing/branch-slots"

export type BranchSlotUsage = BranchSlotsState & {
  isAccountWorkshop: boolean
  hasPaidPeriod: boolean
  /** Yenilemede ücretlendirilen hak sayısı (`effectivePaidBranchSlots`). */
  paid: number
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
      subscriptionStatus: true,
      currentPeriodEnd: true,
    },
  })
  const extra = row?.extraBranchSlots ?? 0
  const state = evaluateBranchSlots({
    customerWorkshopCount: account.workshopIds.length,
    extraBranchSlots: extra,
    isTrialing: row?.subscriptionStatus === "trialing",
  })
  const paid = row ? effectivePaidBranchSlots(row) : 0
  return {
    ...state,
    isAccountWorkshop: account.isAccountWorkshop,
    hasPaidPeriod: isAddonPeriodOpen(row ?? null, new Date()),
    paid,
    granted: Math.max(0, state.limit - paid),
    maxPurchasable: maxPurchasableBranchSlots(extra),
  }
}
