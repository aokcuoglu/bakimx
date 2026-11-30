import { ADDON_CANCEL_ERRORS } from "@/lib/billing/addon-cancellation"
import type { BranchPurchaseAvailability } from "@/lib/billing/branch-slots"
import { formatTrLongDate } from "@/lib/format-date"

/**
 * Şube sihirbazının hak ön kontrolü (`GET /api/branches`) — saf görünüm kararları.
 * Sihirbaz ile "hak doldu" paneli bu modülü paylaşır (#1175, #1180).
 */

/** GET /api/branches'teki bekleyen ek şube iptali (#1175); tarih ISO dizesi. */
export type PendingCancelPreflight = {
  quantity: number
  effectiveAt: string
  resumable: boolean
  /** Tarih geçti, cron henüz uygulamadı. */
  applying: boolean
  /**
   * Geri almayı bugün engelleyen bilinen neden (#1193): hesap atölyesinde bekleyen
   * ödeme. `null` = engel yok ya da kullanıcı `billing.manage` sahibi değil (bilinmez).
   */
  resumeBlockedBy?: "pendingOrder" | null
}

/**
 * Geri almayı engelleyen bekleyen ödeme (#1193). Ucuz koşullar (`resumable`,
 * `billing.manage`, hesap atölyesi) sağlanmadan sayım sorgusuna gerek yoktur:
 * çağıran `pendingOrderCount`u tembel okur (`null` = okunmadı) ve yalnız
 * {@link shouldCountPendingOrders} doğruysa sorgular.
 */
export function shouldCountPendingOrders(i: {
  resumable: boolean
  canManageBilling: boolean
  isAccountWorkshop: boolean
}): boolean {
  return i.resumable && i.canManageBilling && i.isAccountWorkshop
}

export function resumeBlockedBy(i: {
  resumable: boolean
  canManageBilling: boolean
  isAccountWorkshop: boolean
  pendingOrderCount: number
}): "pendingOrder" | null {
  return shouldCountPendingOrders(i) && i.pendingOrderCount > 0 ? "pendingOrder" : null
}

export type SlotPreflight = {
  used: number
  limit: number
  remaining?: number
  canCreate: boolean
  purchase: BranchPurchaseAvailability
  pendingCancel: PendingCancelPreflight | null
}

const EXHAUSTED_NOTE: Record<Exclude<BranchPurchaseAvailability, "available" | "cancelPending">, string> = {
  notAccount: "Ana şubeden yönetilir. Ek şube hakkını ana şubenin yöneticisi satın alır.",
  needsPackage: "Ek şube hakkı almak için önce ücretli Servis Paketi gerekir.",
  noPermission: "Ek şube hakkını yalnızca yöneticiniz satın alabilir; lütfen onunla görüşün.",
  maxReached: "En fazla 20 ek şube hakkı alınabilir.",
}

/**
 * Bekleyen ek şube iptalinde (#1175) neden yeni şube açılamadığı. Sunucu iptal
 * beklerken yeni hak satmaz; geri alınabilir iptal sihirbazda yerinde geri alınır (#1180).
 */
export function cancelPendingNote(pending: PendingCancelPreflight | null): string {
  if (!pending) return "Bekleyen bir ek şube hakkı iptaliniz var. Ayrıntılar Ayarlar → Paketler’de."
  if (pending.applying) return "Ek şube hakkı iptaliniz uygulanıyor; birkaç dakika sonra tekrar deneyin."
  if (pending.resumable) {
    const one = pending.quantity === 1
    return `Dönem sonunda iptal edilecek ${pending.quantity} ek şube hakkınız var; ${one ? "bu hakla" : "bu haklarla"} yeni şube açılamaz. İptali geri alırsanız ${one ? "hak" : "haklar"} yenilemeye dahil olur ve yeni şube açabilirsiniz.`
  }
  return `Ek şube hakkı iptaliniz ${formatTrLongDate(pending.effectiveAt)} tarihinde uygulanacak. İptal edilen haklarla yeni şube açılamaz; o tarihe kadar yeni hak da alınamaz.`
}

/**
 * Yerinde geri alma reddedildikten sonra (#1180) uyarı metni: artık "geri
 * alırsanız açabilirsiniz" sözü verilmez. Bekleyen ödeme bilinen nedendir
 * (ön kontrol onu hesaba katmaz); diğer nedenlerde yol genel olarak Paketler.
 */
export function resumeFailedNote(error: string): string {
  if (error === ADDON_CANCEL_ERRORS.pending_order_resume) {
    return "Bekleyen ödemenizi Ayarlar → Paketler’de tamamlayın ya da iptal edin; ardından iptali geri alabilirsiniz."
  }
  return "İptal şu anda geri alınamadı. Ek şube hakkınızın durumunu Ayarlar → Paketler’de görebilirsiniz."
}

/**
 * Panelin uyarı metni. `resumeError` reddedilen yerinde geri almanın iletisidir;
 * yalnız iptal hâlâ geri alınabilir görünürken metni değiştirir — yenilenen ön
 * kontrol iptali geri alınamaz gösteriyorsa (dönem uzadı, vade geldi) olağan
 * bekleyen iptal metni zaten doğrudur.
 */
export function exhaustedNote(slots: SlotPreflight, resumeError: string | null = null): string {
  if (slots.purchase === "available") {
    return "Tüm şube haklarınız kullanıldı. Yeni şube için ek şube hakkı gerekir."
  }
  if (slots.purchase === "cancelPending") {
    const pending = slots.pendingCancel
    if (resumeError !== null && pending?.resumable === true && !pending.applying) return resumeFailedNote(resumeError)
    // Sihirbaz kapat-aç ile yeniden açıldığında ret iletisi kaybolur; sebep ön kontrolden gelir (#1193).
    if (pending?.resumable === true && !pending.applying && pending.resumeBlockedBy === "pendingOrder") {
      return resumeFailedNote(ADDON_CANCEL_ERRORS.pending_order_resume)
    }
    return cancelPendingNote(pending)
  }
  return EXHAUSTED_NOTE[slots.purchase]
}

export type ExhaustedPanelActions = {
  /** Panelin birincil düğmesi; `null` = yalnız kapatma düğmesi. */
  primary: "purchase" | "resume" | "packages" | "pendingPayment" | null
  dismissLabel: "Vazgeç" | "Kapat"
}

/**
 * "Hak doldu" panelinin düğmeleri (#1180). Geri alma yalnız `cancelPending`te
 * (hesap atölyesi + `billing.manage`) ve iptal hâlâ geri alınabilirken sunulur;
 * bildirim yetkisiz kullanıcıya da döndüğü için `pendingCancel` tek başına yetmez.
 * Reddedilen geri almadan sonra (`resumeFailed`) aynı düğme yeniden sunulmaz —
 * ön kontrol bekleyen ödemeyi hesaba katmadığı için döngüye girerdi; yol Paketler'dir.
 */
export function exhaustedPanelActions(slots: SlotPreflight, resumeFailed: boolean): ExhaustedPanelActions {
  if (slots.purchase === "available") return { primary: "purchase", dismissLabel: "Vazgeç" }
  if (slots.purchase === "cancelPending") {
    const pending = slots.pendingCancel
    if (pending?.resumable === true && !pending.applying) {
      if (pending.resumeBlockedBy === "pendingOrder") return { primary: "pendingPayment", dismissLabel: "Vazgeç" }
      return { primary: resumeFailed ? "packages" : "resume", dismissLabel: "Vazgeç" }
    }
    return { primary: null, dismissLabel: "Kapat" }
  }
  return { primary: null, dismissLabel: "Vazgeç" }
}
