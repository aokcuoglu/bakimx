import "server-only"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { isBranchLapsedUnderActiveAccount } from "@/lib/billing/branch-lapse"
import { getPlanState, isPlanExpiredLock } from "@/lib/plan"

const PLAN_SELECT = {
  planTier: true,
  subscriptionStatus: true,
  approvalStatus: true,
  trialEndsAt: true,
  currentPeriodEnd: true,
  liteFreeGrantedAt: true,
} as const

export type BranchLapse = { lapsedUnderActiveAccount: boolean; accountWorkshopId: string | null }

/** Şubenin dönemi bitmiş ama hesap atölyesi erişimde mi? Gereksiz sorgu yapmaz. */
export async function getBranchLapse(workshopId: string, db = prisma): Promise<BranchLapse> {
  const none: BranchLapse = { lapsedUnderActiveAccount: false, accountWorkshopId: null }
  const workshop = await db.workshop.findUnique({
    where: { id: workshopId },
    select: { id: true, organizationId: true, ...PLAN_SELECT },
  })
  if (!workshop?.organizationId) return none
  if (!isPlanExpiredLock(getPlanState(workshop).lockReason)) return none

  const billing = await resolveBillingAccount(workshop, db)
  if (billing.isAccountWorkshop) return { ...none, accountWorkshopId: billing.accountWorkshopId }
  const account = await db.workshop.findUnique({
    where: { id: billing.accountWorkshopId },
    select: PLAN_SELECT,
  })
  return {
    lapsedUnderActiveAccount: isBranchLapsedUnderActiveAccount({
      isAccountWorkshop: false,
      branch: workshop,
      account,
    }),
    accountWorkshopId: billing.accountWorkshopId,
  }
}
