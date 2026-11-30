import { addonName, type AddonCancellationView, type BranchSlotCancelView } from "@/lib/billing/addon-cancellation"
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
  | "addonCancelPending"
  | "addonCancelLocked"

export const ADDON_LANDING_MESSAGES: Record<Exclude<AddonLandingReason, "addonCancelPending" | "addonCancelLocked">, string> = {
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

function addonCancelMessage(reason: "addonCancelPending" | "addonCancelLocked", key: AddonOrderKey): string {
  const name = addonName(key)
  return reason === "addonCancelPending"
    ? `${name} dönem sonunda iptal edilecek. Yeniden almak için önce aşağıdaki “${name}” satırından “İptali geri al” ile iptali geri alın.`
    : `${name} iptaliniz aşağıdaki satırda yazan tarihte uygulanacak; o tarihe kadar yeniden alınamaz, sonrasında buradan yeniden alabilirsiniz.`
}

export type AddonLandingNotice = {
  reason: AddonLandingReason
  message: string
  /** Bekleyen iptal notlarında: atlanacak ek özellik satırı (#1193). */
  rowKey?: AddonOrderKey
}

export type AddonLanding =
  | { initialAddon: AddonOrderKey; notice?: undefined }
  | { initialAddon?: undefined; notice: AddonLandingNotice | null }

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
  /** Çoklu şube dışı bekleyen dönem sonu iptalleri (`addonCancel.pending`, #1193). */
  addonCancelPending: readonly Pick<AddonCancellationView, "key" | "resumable">[]
}): AddonLanding {
  const { requested, views, canPurchase, hasPendingOrder, branchCancelPending, addonCancelPending } = input
  if (!isAddonOrderKey(requested)) return { notice: null }
  const view = views[requested]
  // Açık ama ek hak alınabilen kalem (çoklu şube): karar `addUnits` ile, durum ile değil.
  const state = view.state === "active" && view.addUnits ? view.addUnits : view.state
  // Açık ama dönem sonunda iptali beklenen ek özellik: pencere zaten açılmazdı, sessiz kalma (#1193).
  const pendingCancel = addonCancelPending.find((entry) => entry.key === requested)
  const reason = ((): AddonLandingReason | null => {
    if (view.state === "active" && !view.addUnits && pendingCancel) {
      if (!canPurchase) return "noPermission"
      if (hasPendingOrder) return "pendingOrder"
      return pendingCancel.resumable ? "addonCancelPending" : "addonCancelLocked"
    }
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
  if (reason === "addonCancelPending" || reason === "addonCancelLocked") {
    return { notice: { reason, message: addonCancelMessage(reason, requested), rowKey: requested } }
  }
  const rowKey = reason === "branchCancelPending" || reason === "branchCancelLocked" ? "multiBranch" : undefined
  return { notice: { reason, message: ADDON_LANDING_MESSAGES[reason], ...(rowKey ? { rowKey } : {}) } }
}
