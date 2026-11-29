import { getPlanState, isPlanExpiredLock, type WorkshopPlanFields } from "@/lib/plan"

/** Dönemi bitmiş şube, hesap (ana şube) erişimi açıkken çıkışa atılmaz; bu sayfaya düşer. */
export const BRANCH_LAPSE_REDIRECT = "/checkout"
export const BRANCH_LAPSED_CODE = "branch_plan_lapsed"
export const BRANCH_LAPSED_SWITCH_MESSAGE =
  "Bu şubenin paketi ana şubeyle hizalanmalı. Ana şubenin paketi aktif; şubenin açılması için destek ekibimize yazın."

/**
 * Şubenin kendi dönemi bitmiş ama hesap atölyesinin erişimi açık mı (#1096)?
 * Bu durumda satın alma yolu yoktur (paket hesaba aittir) ve oturum kapatmak
 * kullanıcıyı çıkmaza sokar.
 */
export function isBranchLapsedUnderActiveAccount(input: {
  isAccountWorkshop: boolean
  branch: WorkshopPlanFields
  account: WorkshopPlanFields | null
}): boolean {
  const { isAccountWorkshop, branch, account } = input
  if (isAccountWorkshop || account == null) return false
  return isPlanExpiredLock(getPlanState(branch).lockReason) && getPlanState(account).hasAccess
}
