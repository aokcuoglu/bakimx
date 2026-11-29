import "server-only"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { isBranchLapsedUnderActiveAccount } from "@/lib/billing/branch-lapse"
import { branchHealSucceeded, healLapsedBranchTx, type BranchHealSource } from "@/lib/billing/branch-plan-heal"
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

/**
 * Hesap aktifken kaymış şubeyi onarır (#1108). Onarıldıysa ya da eşzamanlı bir
 * istek zaten onardıysa true döner. ASLA fırlatmaz: hata olursa false
 * döner ve çağıran mevcut bilgilendirmeye düşer. Çağıran `redirect()`'i bunun
 * DIŞINDA çağırmalıdır. Taklit oturumunda çağrılmaz (çağıran korur).
 */
export async function healBranchLapse(
  workshopId: string,
  opts: { actorUserId: string; source: BranchHealSource },
): Promise<boolean> {
  try {
    const result = await prisma.$transaction((tx) => healLapsedBranchTx(tx, workshopId, opts))
    return branchHealSucceeded(result)
  } catch (error) {
    console.error("[BRANCH PLAN HEAL FAILED]", { workshopId, source: opts.source, error })
    return false
  }
}
