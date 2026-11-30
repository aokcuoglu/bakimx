import type { BranchSlotCancelView } from "@/lib/billing/addon-cancellation"
import { isAddonOrderKey, isPerBranchAddon, type AddonOrderKey } from "@/lib/billing/addon-pricing"
import type { AddonRowViews } from "@/lib/billing/addon-row-state"

export type AddonLandingReason =
  | "trial"
  | "contact"
  | "notAccount"
  | "noPermission"
  | "needsPackage"
  | "pendingOrder"
  | "branchCancelPending"
  | "branchCancelLocked"

export const ADDON_LANDING_MESSAGES: Record<AddonLandingReason, string> = {
  trial: "Denemede bu özellik açık.",
  contact: "Bu ek özellik uygulama içinden satın alınamaz; bizimle iletişime geçin.",
  notAccount: "Ek özellikler ana şubeden satın alınır.",
  noPermission: "Satın alma için yöneticinizle görüşün.",
  needsPackage: "Ek özellik almak için önce Servis Paketi gerekir.",
  pendingOrder: "Bekleyen bir ödeme talebiniz var.",
  branchCancelPending:
    "Dönem sonunda iptal edilecek ek şube hakkınız var. Yeni hak almak için önce aşağıdaki “Çoklu şube” satırından “İptali geri al” ile iptali geri alın.",
  branchCancelLocked: "Ek şube hakkı iptaliniz aşağıdaki “Çoklu şube” satırında yazan tarihte uygulanacak; o tarihe kadar yeni hak alınamaz, sonrasında buradan yeniden alabilirsiniz.",
}

export type AddonLanding =
  | { initialAddon: AddonOrderKey; notice?: undefined }
  | { initialAddon?: undefined; notice: { reason: AddonLandingReason; message: string } | null }

/**
 * `/settings/plans?addon=<anahtar>` ile gelen ziyaretçi için karar (#829): satın
 * alma penceresi yalnız gerçekten satın alınabiliyorsa açılır; açılmıyorsa
 * nedeni söylenir ki kilitli yüzeyden gelen kullanıcı çıkmaza düşmesin.
 *
 * Bekleyen ek şube iptali varken şube başına fiyatlanan kalemin siparişini sunucu
 * `branch_cancel_pending` ile reddeder (`evaluateAddonPurchase`); pencere de o
 * durumda açılmaz, iptali geri almanın yolu söylenir (#1179). `branchCancelPending`
 * sunucunun baktığı kümeyle aynıdır: yalnız vadesi gelmemiş, ücretli hakka
 * çekilmiş iptal (`addonCancel.branchSlots.pending`).
 */
export function resolveAddonLanding(input: {
  requested: string | undefined
  views: AddonRowViews
  canPurchase: boolean
  hasPendingOrder: boolean
  branchCancelPending: Pick<NonNullable<BranchSlotCancelView["pending"]>, "resumable"> | null
}): AddonLanding {
  const { requested, views, canPurchase, hasPendingOrder, branchCancelPending } = input
  if (!isAddonOrderKey(requested)) return { notice: null }
  const view = views[requested]
  // Açık ama ek hak alınabilen kalem (çoklu şube): karar `addUnits` ile, durum ile değil.
  const state = view.state === "active" && view.addUnits ? view.addUnits : view.state
  const reason = ((): AddonLandingReason | null => {
    switch (state) {
      case "trial": return "trial"
      case "contact": return "contact"
      case "notAccount": return "notAccount"
      case "needsPackage": return canPurchase ? "needsPackage" : "noPermission"
      case "purchasable":
        if (!canPurchase) return "noPermission"
        if (hasPendingOrder) return "pendingOrder"
        if (branchCancelPending && isPerBranchAddon(requested)) {
          return branchCancelPending.resumable ? "branchCancelPending" : "branchCancelLocked"
        }
        return null
      default: return null
    }
  })()
  if (reason === null) {
    return state === "purchasable" ? { initialAddon: requested } : { notice: null }
  }
  return { notice: { reason, message: ADDON_LANDING_MESSAGES[reason] } }
}
