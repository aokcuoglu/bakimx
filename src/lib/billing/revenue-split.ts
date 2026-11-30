import type { BillingCycle } from "@prisma/client"
import {
  currentRenewalAddonInputs,
  effectiveRenewalAddonInputs,
  getOrderAmountSplit,
  priceRenewalAddonLines,
  type RenewalAddonInputs,
  type RenewalAddonRow,
} from "@/lib/billing/addon-pricing"

/** Bu ay tahsilatı: paket ve ek özellik payı (#1049). Eski siparişler paket sayılır. */
export function splitMonthRevenue(
  orders: readonly { type: string; amountMinor: number; addonLines?: unknown }[],
): { packageMinor: number; addonMinor: number; totalMinor: number } {
  let packageMinor = 0
  let addonMinor = 0
  for (const o of orders) {
    const split = getOrderAmountSplit(o)
    packageMinor += split.packageAmountMinor
    addonMinor += split.addonAmountMinor
  }
  return { packageMinor, addonMinor, totalMinor: packageMinor + addonMinor }
}

/**
 * Yenileme girdilerinin aylık eşdeğer tutarı (kuruş): yenilemede tahsil edilen
 * kalemlerle (`priceRenewalAddonLines`) aynı fiyatlama, yıllık dönem 12'ye bölünür.
 */
function addonInputsMonthlyMinor(inputs: RenewalAddonInputs, cycle: BillingCycle): number {
  const minor = priceRenewalAddonLines({ keys: inputs.keys, cycle, paidBranchSlots: inputs.paidBranchSlots }).reduce(
    (sum, l) => sum + l.amountMinor,
    0,
  )
  return cycle === "yearly" ? Math.round(minor / 12) : minor
}

/** Admin ek özellik MRR'ının okuduğu hesap satırı; dönem yoksa aylık sayılır. */
type AddonMrrRow = RenewalAddonRow & { billingCycle: BillingCycle | null }

/**
 * Hesaplarda bugün ücretli ek özelliklerin aylık eşdeğeri (kuruş): yıllık dönem
 * 12'ye bölünür. Girdi yenilemeyle aynıdır (`currentRenewalAddonInputs`, #1181):
 * özelliği kapatılmış anahtar sayılmaz, ek şube hakkı yalnız `multiBranch` açıkken
 * ve limite çekilmiş adetle girer, fiyatsız anahtarlar sayılmaz (#1087).
 */
export function computeAddonMrrMinor(workshops: readonly AddonMrrRow[]): number {
  let total = 0
  for (const w of workshops) {
    total += addonInputsMonthlyMinor(currentRenewalAddonInputs(w), w.billingCycle ?? "monthly")
  }
  return total
}

/**
 * Dönem sonunda iptal edilecek ek özellikler düşüldükten sonraki ek özellik
 * MRR'ı (kuruş, aylık eşdeğer; #1177). Girdi bir sonraki yenilemede tahsil
 * edilecek olanla aynıdır (`effectiveRenewalAddonInputs`, #1181): iptali bekleyen
 * hesap lisansları ve ek şube hakları düşülür. Vadesi geçmiş ama henüz
 * uygulanmamış girdi de düşülür: o kalem bir sonraki yenilemede tahsil edilmeyecektir.
 */
export function computeAddonMrrAfterCancellationsMinor(workshops: readonly AddonMrrRow[]): number {
  let total = 0
  for (const w of workshops) {
    total += addonInputsMonthlyMinor(effectiveRenewalAddonInputs(w), w.billingCycle ?? "monthly")
  }
  return total
}
