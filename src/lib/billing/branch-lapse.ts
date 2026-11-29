import type { Workshop } from "@prisma/client"
import { getPlanState, isPlanExpiredLock, type WorkshopPlanFields } from "@/lib/plan"
import { BRANCH_INHERITED_PLAN_FIELDS } from "./branch-plan-sync"

/** Dönemi bitmiş şube, hesap (ana şube) erişimi açıkken çıkışa atılmaz; bu sayfaya düşer. */
export const BRANCH_LAPSE_REDIRECT = "/checkout"
export const BRANCH_LAPSED_CODE = "branch_plan_lapsed"
export const BRANCH_LAPSED_SWITCH_MESSAGE =
  "Bu şubeye şu an geçilemiyor: şubenin paket dönemi güncellenmemiş. Şubenin yeniden açılması için destek ekibimize yazın."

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

/**
 * Dönemi biten oturumun yönlendirme hedefi. Teknisyen rolleri /checkout'a
 * gönderilemez (middleware onları /technician'a geri atar → döngü); onlar
 * şubeye özel bildirimli zorunlu çıkışa gider. `expired=` kalmalı: çerezi
 * yalnız plan kilidi değerleri temizler (session-recovery).
 */
export function branchLapseRedirectTarget(input: {
  lapsed: boolean
  isTechnicianRole: boolean
  lockReason: string | null
}): string {
  const { lapsed, isTechnicianRole, lockReason } = input
  if (!lapsed) return `/login?expired=${lockReason}`
  if (isTechnicianRole) return `/login?expired=${lockReason}&notice=${BRANCH_LAPSED_CODE}`
  return BRANCH_LAPSE_REDIRECT
}

export type BranchInheritedField = (typeof BRANCH_INHERITED_PLAN_FIELDS)[number]
export type BranchInheritedPlan = Pick<Workshop, BranchInheritedField>

export type BranchHealSkipReason =
  | "account_workshop"
  | "account_missing"
  | "not_lapsed"
  | "account_locked"
  | "still_locked"

export type BranchHealDecision =
  | { heal: true; data: BranchInheritedPlan; changed: BranchInheritedField[] }
  | { heal: false; reason: BranchHealSkipReason }

/** Şube onarımının audit eylemi (#1108). */
export const BRANCH_PLAN_HEALED_ACTION = "branch_plan_healed"

export function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  return a === b
}

/**
 * Dönemi hesaptan kaymış şubeyi onarmalı mı (#1108)? Yalnız şube kilitli VE hesap
 * erişimdeyken; yazılacak veri yalnız devralınan altı alandır. Onarımdan sonra
 * şube hâlâ kilitli kalacaksa (Lite hakkı devralınmaz) yazılmaz: aksi halde her
 * istek yeniden yazar ve yönlendirme döngüsü olur. #1128 kararı: Lite damgası
 * (`liteFreeGrantedAt`) bilerek devralınmaz. Ömür boyu Lite hesap `active` +
 * dönemsizse şube altı alanla zaten erişime kavuşur; yalnız hesabın kendi durumu
 * kilitliyse şube `still_locked` kalır ve elle ele alınır. Kilitli olmayan
 * şubenin kayması da bilerek onarılmaz (ödenmiş dönem kısalmaz).
 */
export function planBranchHeal(input: {
  isAccountWorkshop: boolean
  branch: WorkshopPlanFields & BranchInheritedPlan
  account: (WorkshopPlanFields & BranchInheritedPlan) | null
}): BranchHealDecision {
  const { isAccountWorkshop, branch, account } = input
  if (isAccountWorkshop) return { heal: false, reason: "account_workshop" }
  if (account == null) return { heal: false, reason: "account_missing" }
  if (!isPlanExpiredLock(getPlanState(branch).lockReason)) return { heal: false, reason: "not_lapsed" }
  if (!getPlanState(account).hasAccess) return { heal: false, reason: "account_locked" }

  const data = {} as BranchInheritedPlan
  const changed: BranchInheritedField[] = []
  for (const field of BRANCH_INHERITED_PLAN_FIELDS) {
    // Alan başına tek atama; tip her alan için aynı anahtarla eşleşir.
    ;(data as Record<BranchInheritedField, unknown>)[field] = account[field]
    if (!sameValue(branch[field], account[field])) changed.push(field)
  }
  if (!getPlanState({ ...branch, ...data }).hasAccess) return { heal: false, reason: "still_locked" }
  return { heal: true, data, changed }
}

/** Onarımdan sonra rol ana sayfasına dönülür; teknisyen /checkout'a giremez. */
export function branchHealRedirectTarget(input: { isTechnicianRole: boolean }): string {
  return input.isTechnicianRole ? "/technician" : "/dashboard"
}
