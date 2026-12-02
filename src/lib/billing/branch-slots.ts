// Saf (veritabanı bağımsız): scripts/ de içe aktarabilsin diye yalnız göreli içe aktarım.
import {
  ADDON_CANCEL_ERRORS,
  evaluateAddonResumeEligibility,
  parseAddonCancellations,
  type BranchSlotCancelView,
} from "./addon-cancellation"

/** Bir hesabın alabileceği en fazla ek şube (ana şube hariç). */
export const MAX_EXTRA_BRANCH_SLOTS = 20

/** Deneme hesapları ek şube hakkı almadan başlar; admin demo için hak verebilir. */
export const TRIAL_BRANCH_SLOTS = 0

export type BranchSlotsInput = {
  /** Kuruluştaki müşteri atölyesi sayısı (ana şube dahil). */
  customerWorkshopCount: number
  extraBranchSlots: number
  isTrialing: boolean
  /**
   * Dönem sonunda iptal edilecek ücretli hak (#1122, `pendingBranchSlotCancellation`).
   * Hak dönem sonuna kadar hesapta kalır ama yeni şube açmaya YETMEZ: aksi halde
   * kapanacak hakla açılan şube dönem sonunda limitin üstünde kalırdı.
   */
  pendingCancelledSlots?: number
}

export type BranchSlotsState = {
  used: number
  limit: number
  remaining: number
  canCreate: boolean
}

/**
 * Şube kullanımı = müşteri atölyesi sayısı - 1 (ana şube sayılmaz). Limit hesabın
 * `extraBranchSlots` değeridir (iptali bekleyen ücretli haklar düşülür, #1122);
 * deneme hesabında tabanı `TRIAL_BRANCH_SLOTS`'tır, yani admin'in verdiği hak
 * denemede de geçerlidir.
 */
export function evaluateBranchSlots(input: BranchSlotsInput): BranchSlotsState {
  const used = Math.max(0, input.customerWorkshopCount - 1)
  const base = input.isTrialing ? TRIAL_BRANCH_SLOTS : 0
  const pending = Math.max(0, input.pendingCancelledSlots ?? 0)
  const limit = Math.max(base, input.extraBranchSlots - pending)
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

type PaidBranchSlotsRow = {
  addons: readonly string[]
  paidBranchSlots: number
  extraBranchSlots: number
}

/**
 * Hesaptaki ücretli hak sayısı (iptal girdisinden bağımsız): `multiBranch` açık
 * değilse 0 (`effectivePaidAddonKeys` ile aynı süzgeç), açıksa limite çekilmiş
 * `paidBranchSlots`.
 */
export function currentPaidBranchSlots(workshop: PaidBranchSlotsRow): number {
  if (!workshop.addons.includes("multiBranch")) return 0
  return clampPaidBranchSlots(workshop.paidBranchSlots, workshop.extraBranchSlots)
}

/**
 * Dönem sonunda iptal edilecek ücretli hak (#1122): `multiBranch` girdisinin
 * adedi, OKUMA anında ücretli hakka çekilir. Admin ücretli hakkı sonradan
 * düşürdüyse girdi kendiliğinden küçülür; girdi ücretli haktan fazlasını kapatamaz.
 */
export function pendingBranchSlotCancellation(workshop: PaidBranchSlotsRow & { addonCancellations: unknown }): number {
  const entry = parseAddonCancellations(workshop.addonCancellations).find((e) => e.key === "multiBranch")
  if (!entry) return 0
  return Math.min(entry.quantity, currentPaidBranchSlots(workshop))
}

/**
 * Yenileme etkinleşirken `paidBranchSlots`'a yazılacak değer (#1122): ödenen kalem
 * adedi + dönem sonunda iptal edilecek hak, taze limite çekilmiş. İptal edilecek hak
 * dönem sonunda uygulanana kadar ücretli sayılmaya devam eder; yoksa aynı hak
 * etkinleşmede ve dönem sonunda iki kez düşerdi. Kalem varsa `multiBranch` aynı
 * işlemde açılmıştır, bu yüzden özellik süzgeci uygulanmaz.
 */
export function renewedPaidBranchSlots(i: {
  paidQuantity: number
  extraBranchSlots: number
  paidBranchSlots: number
  addonCancellations: unknown
}): number {
  const entry = parseAddonCancellations(i.addonCancellations).find((e) => e.key === "multiBranch")
  const pending = entry ? Math.min(entry.quantity, clampPaidBranchSlots(i.paidBranchSlots, i.extraBranchSlots)) : 0
  return Math.min(i.extraBranchSlots, i.paidQuantity + pending)
}

/**
 * Yenilemede tahsil edilecek ücretli hak sayısı: ücretli hak eksi dönem sonunda
 * iptal edilecek hak (#1122). `addonCancellations` bilerek zorunlu
 * (`effectivePaidAddonKeys` gibi): alanı seçmeyi unutan çağıran iptal edilmiş
 * hakkı tahsil ederdi.
 */
export function effectivePaidBranchSlots(workshop: PaidBranchSlotsRow & { addonCancellations: unknown }): number {
  return currentPaidBranchSlots(workshop) - pendingBranchSlotCancellation(workshop)
}

/**
 * Bugün dönem sonunda iptal edilebilecek en çok ücretli hak (#1122). Kullanımda
 * olan hak önce TANIMLI (ücretsiz) haklardan sayılır; yani iptal edilebilen =
 * min(ücretli, limit − kullanılan), en az 0. Kullanımdaki hak iptal edilemez:
 * dönem sonunda açık bir şube limitin üstünde kalırdı.
 */
export function maxCancellableBranchSlots(i: { paid: number; extraBranchSlots: number; used: number }): number {
  return Math.max(0, Math.min(i.paid, i.extraBranchSlots - i.used))
}

/**
 * Vadesi gelen ek şube iptalinin etkisi (#1122): gerçekten kapanan adet =
 * min(girdi, ücretli, limit − kullanılan). Limit (`extraBranchSlots`) ve ücretli
 * kısım (`paidBranchSlots`) BİRLİKTE düşer; tanımlı (ücretsiz) haklar değişmez.
 * İstekten sonra admin ücretli hakkı düşürdüyse ya da (hak dışı yoldan) şube
 * açıldıysa adet küçülür; hiçbir durumda açık bir şube limitin üstünde kalmaz.
 */
export function planBranchSlotCancellation(i: {
  quantity: number
  extraBranchSlots: number
  paidBranchSlots: number
  addons: readonly string[]
  used: number
}): { applied: number; extraBranchSlots: number; paidBranchSlots: number } {
  const paid = currentPaidBranchSlots({ addons: i.addons, paidBranchSlots: i.paidBranchSlots, extraBranchSlots: i.extraBranchSlots })
  const applied = Math.max(0, Math.min(i.quantity, paid, i.extraBranchSlots - i.used))
  return {
    applied,
    extraBranchSlots: i.extraBranchSlots - applied,
    paidBranchSlots: Math.max(0, i.paidBranchSlots - applied),
  }
}

export const BRANCH_SLOT_CANCEL_ERRORS = {
  not_paid: "Ücretli ek şube hakkınız yok; tanımlı haklar için destek ekibiyle görüşün.",
  in_use:
    "Ücretli ek şube haklarınızın tümü kullanımda. İptal için önce bir şubenin kapatılması gerekir; destek ekibiyle görüşün.",
  already_cancelled: "Ek şube hakkı için bekleyen bir iptal var; adedi değiştirmek için önce iptali geri alın.",
} as const

export function branchSlotOverMaxError(max: number): string {
  return `En fazla ${max} ek şube hakkı iptal edilebilir; kalan haklar kullanımda.`
}

export type BranchSlotCancelEligibilityInput = {
  isAccountWorkshop: boolean
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  now: Date
  /** İstenen adet (şemadan geçmiş, ≥ 1). */
  quantity: number
  addons: readonly string[]
  extraBranchSlots: number
  paidBranchSlots: number
  /** Kullanılan ek şube (müşteri atölyesi − 1), hesap satırı kilidi altında sayılır. */
  used: number
  hasPendingOrder: boolean
  /** Hesabın mevcut `addonCancellations` değeri (ham Json). */
  existing: unknown
}

export type BranchSlotCancelEligibility =
  | { ok: true; quantity: number; effectiveAt: Date }
  | {
      ok: false
      reason: "not_account" | "no_open_period" | "already_cancelled" | "not_paid" | "in_use" | "over_max" | "pending_order"
      error: string
    }

/** Ek şube hakkı dönem sonunda iptal edilebilir mi (#1122)? Saf karar; DB okumaları çağıranda. */
export function evaluateBranchSlotCancelEligibility(i: BranchSlotCancelEligibilityInput): BranchSlotCancelEligibility {
  if (!i.isAccountWorkshop) return { ok: false, reason: "not_account", error: ADDON_CANCEL_ERRORS.not_account }
  const end = i.currentPeriodEnd
  if (i.subscriptionStatus !== "active" || !end || end.getTime() <= i.now.getTime()) {
    return { ok: false, reason: "no_open_period", error: ADDON_CANCEL_ERRORS.no_open_period }
  }
  if (parseAddonCancellations(i.existing).some((e) => e.key === "multiBranch")) {
    return { ok: false, reason: "already_cancelled", error: BRANCH_SLOT_CANCEL_ERRORS.already_cancelled }
  }
  const paid = currentPaidBranchSlots(i)
  if (paid <= 0) return { ok: false, reason: "not_paid", error: BRANCH_SLOT_CANCEL_ERRORS.not_paid }
  const max = maxCancellableBranchSlots({ paid, extraBranchSlots: i.extraBranchSlots, used: i.used })
  if (max <= 0) return { ok: false, reason: "in_use", error: BRANCH_SLOT_CANCEL_ERRORS.in_use }
  if (i.quantity > max) return { ok: false, reason: "over_max", error: branchSlotOverMaxError(max) }
  if (i.hasPendingOrder) return { ok: false, reason: "pending_order", error: ADDON_CANCEL_ERRORS.pending_order }
  return { ok: true, quantity: i.quantity, effectiveAt: end }
}

/**
 * Paket siparişinde bu siparişle EKLENEN ek şube hakkı (#1121). Sunucu sipariş
 * açarken `billingSnapshot.addedBranchSlots`'a yazar, sonra değişmez. Eski
 * siparişlerde ve bozuk değerde 0 (yenileme davranışı); en fazla `MAX_EXTRA_BRANCH_SLOTS`.
 */
export function getOrderAddedBranchSlots(snapshot: unknown): number {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return 0
  const raw = (snapshot as Record<string, unknown>).addedBranchSlots
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) return 0
  return Math.min(raw, MAX_EXTRA_BRANCH_SLOTS)
}

export type FirstPurchaseBranchSlots =
  | { ok: true; added: number; max: number }
  | { ok: false; error: string; max: number }

/**
 * İlk satın almada (ya da dönemi bitmiş paketi yeniden alırken) paketle aynı
 * ödemeye eklenecek ek şube adedi (#1121). Saf karar: seçim yoksa her durumda
 * geçer. `max` sunulabilecek en çok adettir; şubede ve açık dönemde 0 (açık
 * dönemde hak Ayarlar → Paketler'den orantılı alınır).
 */
export function evaluateFirstPurchaseBranchSlots(i: {
  isAccountWorkshop: boolean
  periodOpen: boolean
  extraBranchSlots: number
  requested: number
}): FirstPurchaseBranchSlots {
  const offerable = i.isAccountWorkshop && !i.periodOpen
  const max = offerable ? maxPurchasableBranchSlots(i.extraBranchSlots) : 0
  if (i.requested <= 0) return { ok: true, added: 0, max }
  if (!i.isAccountWorkshop) return { ok: false, error: "Ek şube hakkı ana şubeden satın alınır.", max }
  if (i.periodOpen) {
    return { ok: false, error: "Ek şube hakkını açık dönemde Ayarlar → Paketler’den satın alın.", max }
  }
  if (i.requested > max) {
    return {
      ok: false,
      max,
      error: `En fazla ${MAX_EXTRA_BRANCH_SLOTS} ek şube hakkı alınabilir; şu an en çok ${max} adet ekleyebilirsiniz.`,
    }
  }
  return { ok: true, added: i.requested, max }
}

export type BranchPurchaseAvailability =
  | "available"
  | "notAccount"
  | "needsPackage"
  | "noPermission"
  | "cancelPending"
  | "maxReached"

/**
 * Hak bittiğinde kullanıcıya gösterilecek yol: satın alınabiliyor mu, değilse neden.
 * Sıra: önce yapısal engeller (ana şube, ücretli dönem), sonra yetki, sonra bekleyen
 * ek şube iptali (#1175), en son tavan. Bekleyen iptal varken sunucu yeni hak satın
 * almayı reddeder (`multiBranch` için bekleyen iptal); kullanıcı satın almaya değil
 * "İptali geri al"a yönlendirilir (şube sihirbazında yerinde, #1180; ya da Ayarlar →
 * Paketler'de). `pendingCancel` bilerek
 * zorunlu: alanı geçmeyi unutan çağıran reddedilecek bir satın almayı önerirdi.
 */
export function branchPurchaseAvailability(i: {
  isAccountWorkshop: boolean
  hasPaidPeriod: boolean
  canPurchase: boolean
  maxPurchasable: number
  /** Dönem sonunda iptal edilecek ücretli hak (`pendingBranchSlotCancellation`). */
  pendingCancel: number
  /**
   * Bekleyen iptalin vadesi geçti, cron henüz uygulamadı (#1193). Dönem de bitmiş
   * olduğundan `hasPaidPeriod` yanlış olur; "paket gerekir" demek yerine iptalin
   * uygulanmakta olduğu söylenir (yalnız ana şube dışı nedenlerin önüne geçer).
   */
  pendingCancelApplying: boolean
}): BranchPurchaseAvailability {
  if (!i.isAccountWorkshop) return "notAccount"
  if (i.pendingCancelApplying && i.pendingCancel > 0) return "cancelPending"
  if (!i.hasPaidPeriod) return "needsPackage"
  if (!i.canPurchase) return "noPermission"
  if (i.pendingCancel > 0) return "cancelPending"
  if (i.maxPurchasable <= 0) return "maxReached"
  return "available"
}

/**
 * Şube hakkı sayımı — Paketler başlığı, sihirbaz ve 409 iletisi tek kuraldan (#1193).
 * Payda bugün tutulan haklardır: limit (iptali bekleyenler düşülmüş) + dönem
 * sonunda kapanacaklar; böylece "1 / 2" her yüzeyde aynıdır.
 */
export function branchSlotRatio(i: { used: number; limit: number; pendingCancel: number }): string {
  return `${i.used} / ${i.limit + Math.max(0, i.pendingCancel)}`
}

export function branchSlotCountLabel(i: { used: number; limit: number; pendingCancel: number }): string {
  return `Kullanılan: ${branchSlotRatio(i)} şube hakkı`
}

/**
 * Şube kapatma penceresi "Çoklu şube" satırına bağlansın mı (#1193)? Yalnız bir şube
 * kapandıktan SONRA ek hak iptali gerçekten mümkün olacaksa: aynı sunucu kuralı,
 * kullanım bir eksik ve bekleyen sipariş dahil.
 */
export function slotCancelAfterClose(i: {
  hasClosableBranches: boolean
  canPurchase: boolean
  isAccountWorkshop: boolean
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  now: Date
  addons: readonly string[]
  extraBranchSlots: number
  paidBranchSlots: number
  /** Kapatmadan ÖNCEki kullanım. */
  used: number
  hasPendingOrder: boolean
  existing: unknown
}): boolean {
  if (!i.hasClosableBranches || !i.canPurchase) return false
  return evaluateBranchSlotCancelEligibility({
    isAccountWorkshop: i.isAccountWorkshop,
    subscriptionStatus: i.subscriptionStatus,
    currentPeriodEnd: i.currentPeriodEnd,
    now: i.now,
    quantity: 1,
    addons: i.addons,
    extraBranchSlots: i.extraBranchSlots,
    paidBranchSlots: i.paidBranchSlots,
    used: Math.max(0, i.used - 1),
    hasPendingOrder: i.hasPendingOrder,
    existing: i.existing,
  }).ok
}

/** Şube sihirbazında ve 409 yanıtında gösterilen bekleyen ek şube iptali (#1175). */
export type BranchSlotCancelNotice = {
  /** Ücretli hakka çekilmiş iptal adedi (`pendingBranchSlotCancellation`). */
  quantity: number
  effectiveAt: Date
  /** Ayarlar → Paketler'de "İptali geri al" bugün kullanılabilir mi? */
  resumable: boolean
  /**
   * Tarih geçti ama cron girdiyi henüz uygulamadı (`effectiveAt <= now`). Kapı hakkı
   * hâlâ düşer; kullanıcıya birkaç dakika sonra yeniden denemesi söylenir.
   */
  applying: boolean
}

/**
 * Bekleyen ek şube iptalinin kullanıcıya anlatılacak hali (#1175); yoksa `null`.
 * Adet `pendingBranchSlotCancellation` ile aynıdır, yani şube açma kapısının
 * düştüğü hakla birebir örtüşür. Vadesi geçmiş ama cron'un henüz uygulamadığı
 * girdi GİZLENMEZ (kapı onu hâlâ düşer): bildirim döner, geri alınamaz işaretlenir.
 */
export function pendingBranchSlotCancelNotice(i: {
  isAccountWorkshop: boolean
  addons: readonly string[]
  extraBranchSlots: number
  paidBranchSlots: number
  addonCancellations: unknown
  currentPeriodEnd: Date | null
  now: Date
}): BranchSlotCancelNotice | null {
  const quantity = pendingBranchSlotCancellation(i)
  if (quantity <= 0) return null
  const entry = parseAddonCancellations(i.addonCancellations).find((e) => e.key === "multiBranch")
  if (!entry) return null
  const resumable = evaluateAddonResumeEligibility({
    isAccountWorkshop: i.isAccountWorkshop,
    currentPeriodEnd: i.currentPeriodEnd,
    now: i.now,
    key: "multiBranch",
    hasPendingOrder: false,
    existing: i.addonCancellations,
  }).ok
  const applying = entry.effectiveAt.getTime() <= i.now.getTime()
  return { quantity, effectiveAt: entry.effectiveAt, resumable, applying }
}

/**
 * Ayarlar → Paketler'de ek şube satırının iptal durumu (#1122). Bekleyen girdi,
 * adedi ücretli hakka çekildikten sonra 0'a inmediyse ve vadesi gelmediyse
 * gösterilir; yoksa bugün iptal edilebilecek en çok adet
 * (`evaluateBranchSlotCancelEligibility` ile aynı kural). Bekleyen sipariş burada
 * ELENMEZ: düğme görünür kalır, sunucu nedenini söyler. Şubede çağrılmaz.
 */
export function buildBranchSlotCancelView(i: {
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  addons: readonly string[]
  addonCancellations: unknown
  extraBranchSlots: number
  paidBranchSlots: number
  usedBranchSlots: number
  now: Date
}): BranchSlotCancelView {
  const entry = parseAddonCancellations(i.addonCancellations).find((e) => e.key === "multiBranch")
  if (entry) {
    const quantity = pendingBranchSlotCancellation(i)
    if (quantity <= 0 || entry.effectiveAt.getTime() <= i.now.getTime()) return { cancellable: 0, pending: null }
    const resumable = evaluateAddonResumeEligibility({
      isAccountWorkshop: true,
      currentPeriodEnd: i.currentPeriodEnd,
      now: i.now,
      key: entry.key,
      hasPendingOrder: false,
      existing: i.addonCancellations,
    }).ok
    return { cancellable: 0, pending: { quantity, effectiveAt: entry.effectiveAt, resumable } }
  }
  const eligible = evaluateBranchSlotCancelEligibility({
    isAccountWorkshop: true,
    subscriptionStatus: i.subscriptionStatus,
    currentPeriodEnd: i.currentPeriodEnd,
    now: i.now,
    quantity: 1,
    addons: i.addons,
    extraBranchSlots: i.extraBranchSlots,
    paidBranchSlots: i.paidBranchSlots,
    used: i.usedBranchSlots,
    hasPendingOrder: false,
    existing: i.addonCancellations,
  }).ok
  if (!eligible) return { cancellable: 0, pending: null }
  const paid = currentPaidBranchSlots(i)
  return { cancellable: maxCancellableBranchSlots({ paid, extraBranchSlots: i.extraBranchSlots, used: i.usedBranchSlots }), pending: null }
}

/**
 * Ek şube satırının eylemleri (#1122). "Hak iptal et" satın alma tavanından
 * bağımsızdır: 20 hak tavanındaki hesap da iptal edebilmelidir.
 */
export function branchRowActions(i: {
  rowActive: boolean
  addUnitsPurchasable: boolean
  canPurchaseHandler: boolean
  canCancelHandler: boolean
  maxPurchasable: number
  cancellable: number
  hasPendingCancel: boolean
}): { add: boolean; cancel: boolean } {
  if (!i.rowActive || i.hasPendingCancel) return { add: false, cancel: false }
  return {
    add: i.addUnitsPurchasable && i.canPurchaseHandler && i.maxPurchasable > 0,
    cancel: i.canCancelHandler && i.cancellable > 0,
  }
}

function branchSlotsExhaustedMessage(
  used: number,
  limit: number,
  pendingCancel: BranchSlotCancelNotice | null,
  ratioPending: number,
): string {
  const head = `Şube hakkınız doldu (${branchSlotRatio({ used, limit, pendingCancel: ratioPending })}).`
  if (!pendingCancel) return `${head} Yeni şube için ek şube hakkı gerekir.`
  if (pendingCancel.applying) return `${head} Ek şube hakkı iptaliniz uygulanıyor; birkaç dakika sonra tekrar deneyin.`
  if (pendingCancel.resumable) {
    return `${head} Dönem sonunda iptal edilecek ek şube hakkınız var; yeni şube için iptali geri alın.`
  }
  return `${head} Ek şube hakkı iptaliniz dönem sonunda uygulanacak; o zamana kadar yeni hak alınamaz.`
}

/**
 * Şube hakkı dolduğunda 409 ile dönen hata. Bekleyen ek şube iptali varsa (#1175)
 * kod `branch_slots_cancel_pending` olur: istemci satın alma önermez, çünkü sunucu
 * iptal beklerken yeni hak satmaz; şube sihirbazı ön kontrolü yeniler ve geri
 * alınabilir iptali yerinde geri almayı sunar (#1180).
 */
export class BranchSlotsExhaustedError extends Error {
  readonly code: "branch_slots_exhausted" | "branch_slots_cancel_pending"
  /** Bekleyen iptal Ayarlar → Paketler'de bugün geri alınabilir mi? */
  readonly resumable: boolean
  constructor(
    readonly used: number,
    readonly limit: number,
    readonly pendingCancel: BranchSlotCancelNotice | null = null,
    /** Payda için kapanacak hak adedi; bildirim yoksa (şube oturumu) da verilebilir (#1193). */
    ratioPending: number = pendingCancel?.quantity ?? 0,
  ) {
    super(branchSlotsExhaustedMessage(used, limit, pendingCancel, ratioPending))
    this.name = "BranchSlotsExhaustedError"
    this.code = pendingCancel ? "branch_slots_cancel_pending" : "branch_slots_exhausted"
    this.resumable = pendingCancel?.resumable ?? false
  }
}
