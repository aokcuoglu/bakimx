import type { BillingCycle } from "@prisma/client"
import { pendingCancelledKeys } from "@/lib/billing/addon-cancellation"
import { getOrderAmountSplit, isAddonOrderKey, priceRenewalAddonLines } from "@/lib/billing/addon-pricing"
import { pendingBranchSlotCancellation } from "@/lib/billing/branch-slots"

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

/** Dönem tutarının aylık eşdeğeri (kuruş): yıllık dönem 12'ye bölünür. */
function monthlyEquivalentMinor(minor: number, cycle: BillingCycle): number {
  return cycle === "yearly" ? Math.round(minor / 12) : minor
}

function renewalAddonMinor(keys: readonly string[], cycle: BillingCycle, paidBranchSlots: number): number {
  return priceRenewalAddonLines({ keys, cycle, paidBranchSlots }).reduce((sum, l) => sum + l.amountMinor, 0)
}

/**
 * Hesaplarda satın alınmış ek özelliklerin aylık eşdeğeri (kuruş): yıllık
 * dönem 12'ye bölünür. Yenilemede tahsil edilen kalemlerle aynı kural:
 * fiyatsız anahtarlar sayılmaz, ücretli ek şube hakları adet × fiyat girer (#1087).
 */
export function computeAddonMrrMinor(
  workshops: readonly {
    paidAddons: readonly string[]
    billingCycle: BillingCycle | null
    paidBranchSlots?: number
  }[],
): number {
  let total = 0
  for (const w of workshops) {
    const cycle: BillingCycle = w.billingCycle ?? "monthly"
    total += monthlyEquivalentMinor(renewalAddonMinor(w.paidAddons.filter(isAddonOrderKey), cycle, w.paidBranchSlots ?? 0), cycle)
  }
  return total
}

/**
 * Dönem sonunda iptal edilecek ek özellikler düşüldükten sonraki ek özellik
 * MRR'ı (kuruş, aylık eşdeğer; #1177). `computeAddonMrrMinor` ile aynı kural,
 * yalnız iptali bekleyen hesap lisansları (`pendingCancelledKeys`) sayılmaz ve
 * ücretli ek şube hakkından iptali bekleyen adet (`pendingBranchSlotCancellation`)
 * düşülür. Vadesi geçmiş ama henüz uygulanmamış girdi de düşülür: o kalem bir
 * sonraki yenilemede tahsil edilmeyecektir.
 *
 * `addonCancellations` bilerek zorunlu (`effectivePaidBranchSlots` gibi): alanı
 * seçmeyi unutan çağıran iptal edilen kalemi gelir sayardı.
 */
export function computeAddonMrrAfterCancellationsMinor(
  workshops: readonly {
    paidAddons: readonly string[]
    billingCycle: BillingCycle | null
    paidBranchSlots?: number
    addons: readonly string[]
    extraBranchSlots: number
    /** Hesabın ham `addonCancellations` Json değeri; bozuk girdi yok sayılır. */
    addonCancellations: unknown
  }[],
): number {
  let total = 0
  for (const w of workshops) {
    const cycle: BillingCycle = w.billingCycle ?? "monthly"
    const cancelled = new Set<string>(pendingCancelledKeys(w.addonCancellations))
    const keys = w.paidAddons.filter(isAddonOrderKey).filter((k) => !cancelled.has(k))
    const paid = w.paidBranchSlots ?? 0
    const pendingSlots = pendingBranchSlotCancellation({
      addons: w.addons,
      paidBranchSlots: paid,
      extraBranchSlots: w.extraBranchSlots,
      addonCancellations: w.addonCancellations,
    })
    const slots = Math.max(0, paid - pendingSlots)
    total += monthlyEquivalentMinor(renewalAddonMinor(keys, cycle, slots), cycle)
  }
  return total
}
