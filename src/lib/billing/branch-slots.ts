// Saf (veritabanı bağımsız): scripts/ de içe aktarabilsin diye göreli içe aktarım yok.

/** Bir hesabın alabileceği en fazla ek şube (ana şube hariç). */
export const MAX_EXTRA_BRANCH_SLOTS = 20

/** Deneme hesapları ek şube hakkı almadan başlar; admin demo için hak verebilir. */
export const TRIAL_BRANCH_SLOTS = 0

export type BranchSlotsInput = {
  /** Kuruluştaki müşteri atölyesi sayısı (ana şube dahil). */
  customerWorkshopCount: number
  extraBranchSlots: number
  isTrialing: boolean
}

export type BranchSlotsState = {
  used: number
  limit: number
  remaining: number
  canCreate: boolean
}

/**
 * Şube kullanımı = müşteri atölyesi sayısı - 1 (ana şube sayılmaz). Limit hesabın
 * `extraBranchSlots` değeridir; deneme hesabında tabanı `TRIAL_BRANCH_SLOTS`'tır,
 * yani admin'in verdiği hak denemede de geçerlidir.
 */
export function evaluateBranchSlots(input: BranchSlotsInput): BranchSlotsState {
  const used = Math.max(0, input.customerWorkshopCount - 1)
  const base = input.isTrialing ? TRIAL_BRANCH_SLOTS : 0
  const limit = Math.max(base, input.extraBranchSlots)
  const remaining = Math.max(0, limit - used)
  return { used, limit, remaining, canCreate: used < limit }
}

/** Limit düşürülürken ücretli kısım yeni limite çekilir (invariant: paid <= limit). */
export function clampPaidBranchSlots(paid: number, nextLimit: number): number {
  return Math.max(0, Math.min(paid, nextLimit))
}

/** Bir hesabın şu anki hakkına göre en fazla kaç ek şube hakkı daha alabileceği. */
export function maxPurchasableBranchSlots(extraBranchSlots: number): number {
  return Math.max(0, MAX_EXTRA_BRANCH_SLOTS - extraBranchSlots)
}

/**
 * Satın alınan `delta` hak: tanımlı limit (`extra`) ve ücretli kısım (`paid`) birlikte
 * artar. Üst sınır aşılırsa limit `MAX_EXTRA_BRANCH_SLOTS`'a çekilir (ödenmiş bir
 * callback asla düşmez); ücretli kısım hiçbir zaman limiti aşmaz (paid <= extra).
 */
export function applyPurchasedBranchSlots(i: { extra: number; paid: number; delta: number }): {
  extraBranchSlots: number
  paidBranchSlots: number
  clamped: boolean
} {
  const requested = i.extra + i.delta
  const extraBranchSlots = Math.min(MAX_EXTRA_BRANCH_SLOTS, requested)
  const paidBranchSlots = Math.min(extraBranchSlots, i.paid + i.delta)
  return { extraBranchSlots, paidBranchSlots, clamped: requested > MAX_EXTRA_BRANCH_SLOTS }
}

/**
 * Yenilemede tahsil edilecek ücretli hak sayısı: `multiBranch` açık değilse 0
 * (`effectivePaidAddonKeys` ile aynı süzgeç), açıksa limite çekilmiş `paidBranchSlots`.
 */
export function effectivePaidBranchSlots(workshop: {
  addons: readonly string[]
  paidBranchSlots: number
  extraBranchSlots: number
}): number {
  if (!workshop.addons.includes("multiBranch")) return 0
  return clampPaidBranchSlots(workshop.paidBranchSlots, workshop.extraBranchSlots)
}

export type BranchPurchaseAvailability = "available" | "notAccount" | "needsPackage" | "noPermission" | "maxReached"

/**
 * Hak bittiğinde kullanıcıya gösterilecek yol: satın alınabiliyor mu, değilse neden.
 * Sıra: önce yapısal engeller (ana şube, ücretli dönem), sonra yetki, en son tavan.
 */
export function branchPurchaseAvailability(i: {
  isAccountWorkshop: boolean
  hasPaidPeriod: boolean
  canPurchase: boolean
  maxPurchasable: number
}): BranchPurchaseAvailability {
  if (!i.isAccountWorkshop) return "notAccount"
  if (!i.hasPaidPeriod) return "needsPackage"
  if (!i.canPurchase) return "noPermission"
  if (i.maxPurchasable <= 0) return "maxReached"
  return "available"
}

export class BranchSlotsExhaustedError extends Error {
  readonly code = "branch_slots_exhausted"
  constructor(
    readonly used: number,
    readonly limit: number,
  ) {
    super(`Şube hakkınız doldu (${used}/${limit}). Yeni şube için ek şube hakkı gerekir.`)
    this.name = "BranchSlotsExhaustedError"
  }
}
