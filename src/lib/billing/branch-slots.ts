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
