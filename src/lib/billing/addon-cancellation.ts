import type { AddonFeature } from "../plan"
import { ADDON_CATALOG } from "../plans-catalog"
import { addonKeyFeatures, isEffectivelyPaidAddonKey, type AddonOrderKey } from "./addon-paid"

/**
 * Ek özelliğin dönem sonunda self-servis iptali (#1052) — saf kararlar.
 *
 * Veri: hesap atölyesinde `Workshop.addonCancellations` (Json). Her girdi bir
 * anahtarın `effectiveAt` anında kapanacağını söyler; o ana kadar özellik açık
 * kalır, yenileme fiyatlamasına (`effectivePaidAddonKeys`) girmez. Vadesi gelen
 * girdi `applyDueAddonCancellationsTx` ile uygulanır (faturalama action'ları,
 * aktivasyon, faturalama cron'u).
 *
 * `addon-pricing.ts` bu modülü içe aktarır; döngü olmasın diye anahtar kümesi ve
 * "ücretli anahtar" süzgeci yaprak `addon-paid.ts`ten alınır (#1204).
 */

/** Girdi taşıyabilen anahtarlar (`ADDON_ORDER_KEYS` ile aynı küme; test eşitliği bekçiler). */
export const ADDON_CANCELLATION_KEYS = ["vinLookup", "ocrIntake", "multiBranch"] as const satisfies readonly AddonOrderKey[]

/**
 * "İptal et" ile tek tıkta iptal edilen hesap lisansı anahtarları. Ek şube hakkı
 * (`multiBranch`) da self-servis iptal edilir ama adetlidir ve ayrı yoldan gider
 * (#1122, `cancelBranchSlotsAtPeriodEnd` / `evaluateBranchSlotCancelEligibility`).
 */
export const SELF_CANCELLABLE_ADDON_KEYS = ["vinLookup", "ocrIntake"] as const satisfies readonly AddonOrderKey[]
export type SelfCancellableAddonKey = (typeof SELF_CANCELLABLE_ADDON_KEYS)[number]

export function isSelfCancellableAddonKey(v: unknown): v is SelfCancellableAddonKey {
  return typeof v === "string" && (SELF_CANCELLABLE_ADDON_KEYS as readonly string[]).includes(v)
}

export type AddonCancellationEntry = {
  key: AddonOrderKey
  /**
   * Kapanacak adet. Hesap lisansında daima 1; ek şube girdisinde (#1122) iptal
   * edilecek ücretli hak sayısı — okunurken ücretli hakka çekilir
   * (`pendingBranchSlotCancellation`).
   */
  quantity: number
  effectiveAt: Date
  requestedAt: Date
  requestedByUserId: string | null
}

/** Json sütununa yazılacak biçim (tarihler ISO dize). */
export type AddonCancellationJson = {
  key: AddonOrderKey
  quantity: number
  effectiveAt: string
  requestedAt: string
  requestedByUserId: string | null
}

function isCancellationKey(v: unknown): v is AddonOrderKey {
  return typeof v === "string" && (ADDON_CANCELLATION_KEYS as readonly string[]).includes(v)
}

function toDate(v: unknown): Date | null {
  if (typeof v !== "string" && !(v instanceof Date)) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Json sütunundan toleranslı okuma; bozuk girdi düşer, aynı anahtarın ilk girdisi kalır. */
export function parseAddonCancellations(value: unknown): AddonCancellationEntry[] {
  if (!Array.isArray(value)) return []
  const out: AddonCancellationEntry[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue
    const r = raw as Record<string, unknown>
    if (!isCancellationKey(r.key) || seen.has(r.key)) continue
    const quantity = r.quantity === undefined ? 1 : r.quantity
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue
    const effectiveAt = toDate(r.effectiveAt)
    const requestedAt = toDate(r.requestedAt)
    if (!effectiveAt || !requestedAt) continue
    const requestedByUserId = typeof r.requestedByUserId === "string" ? r.requestedByUserId : null
    seen.add(r.key)
    out.push({ key: r.key, quantity, effectiveAt, requestedAt, requestedByUserId })
  }
  return out
}

export function serializeAddonCancellations(entries: readonly AddonCancellationEntry[]): AddonCancellationJson[] {
  return entries.map((e) => ({
    key: e.key,
    quantity: e.quantity,
    effectiveAt: e.effectiveAt.toISOString(),
    requestedAt: e.requestedAt.toISOString(),
    requestedByUserId: e.requestedByUserId,
  }))
}

/**
 * İptali bekleyen (henüz uygulanmamış) anahtarlar; yenileme bunları tahsil etmez.
 * Ek şube girdisi de listelenir; o kalem anahtardan değil ücretli hak sayısından
 * fiyatlandığı için (`priceRenewalAddonLines`) tahsilata etkisi yoktur, yenilemede
 * yalnız iptal edilen adet düşülür (`effectivePaidBranchSlots`).
 */
export function pendingCancelledKeys(value: unknown): AddonOrderKey[] {
  return parseAddonCancellations(value).map((e) => e.key)
}

export function addonName(key: string): string {
  return ADDON_CATALOG.find((a) => a.key === key)?.name ?? key
}

/**
 * "İptali geri al" onayının açıklaması (#1180). `date` biçimlenmiş yenileme
 * tarihidir (çağıran `formatTrLongDate` ile verir; bu modül saf kalır). Ek şube
 * hakkında adet tekil/çoğul çekilir; geri alma anında ödeme alınmadığını söyler.
 */
export function addonResumeDescription(key: string, quantity: number, date: string): string {
  if (key === "multiBranch") {
    const subject = quantity === 1 ? "Bu hak" : "Bu haklar"
    return `${quantity} ek şube hakkının iptali geri alınacak. ${subject} ${date} tarihindeki yenilemeye dahil edilir ve ücretlendirilir; yeni şube açmak için hemen kullanılabilir. Şimdi ödeme alınmaz.`
  }
  return `${addonName(key)} iptali geri alınacak; ${date} tarihindeki yenilemeye dahil edilir ve ücretlendirilir. Şimdi ödeme alınmaz.`
}

export const ADDON_CANCEL_ERRORS = {
  not_account: "Ek özellikler ana şubeden yönetilir.",
  unsupported_key: "Bu ek özellik buradan iptal edilemez; destek ekibiyle görüşün.",
  no_open_period: "Ek özellik iptali için açık bir paket dönemi gerekir.",
  not_paid: "Bu ek özellik hesabınıza tanımlı; iptal için destek ekibiyle görüşün.",
  pending_order: "Bekleyen bir ödemeniz varken ek özellik iptal edilemez.",
  pending_order_resume: "Bekleyen bir ödemeniz varken ek özellik iptali geri alınamaz.",
  not_cancelled: "Bu ek özellik için bekleyen bir iptal yok.",
  period_extended: "Dönem uzatıldığı için iptal geri alınamaz; ek özellik kapandıktan sonra yeniden satın alabilirsiniz.",
  already_effective: "Dönem sona erdi; paketi yeniledikten sonra ek özelliği yeniden satın alabilirsiniz.",
} as const

export type AddonCancelEligibilityInput = {
  isAccountWorkshop: boolean
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  now: Date
  key: string
  paidAddons: readonly string[]
  addons: readonly string[]
  hasPendingOrder: boolean
  /** Hesabın mevcut `addonCancellations` değeri (ham Json). */
  existing: unknown
}

export type AddonCancelEligibility =
  | { ok: true; key: SelfCancellableAddonKey; effectiveAt: Date }
  | {
      ok: false
      reason: "not_account" | "unsupported_key" | "no_open_period" | "not_paid" | "already_cancelled" | "pending_order"
      error: string
    }

/** Ek özellik dönem sonunda iptal edilebilir mi? Saf karar; DB okumaları çağıranda. */
export function evaluateAddonCancelEligibility(i: AddonCancelEligibilityInput): AddonCancelEligibility {
  if (!i.isAccountWorkshop) return { ok: false, reason: "not_account", error: ADDON_CANCEL_ERRORS.not_account }
  if (!isSelfCancellableAddonKey(i.key)) {
    return { ok: false, reason: "unsupported_key", error: ADDON_CANCEL_ERRORS.unsupported_key }
  }
  const end = i.currentPeriodEnd
  if (i.subscriptionStatus !== "active" || !end || end.getTime() <= i.now.getTime()) {
    return { ok: false, reason: "no_open_period", error: ADDON_CANCEL_ERRORS.no_open_period }
  }
  if (!isEffectivelyPaidAddonKey(i.key, i.paidAddons, i.addons)) {
    return { ok: false, reason: "not_paid", error: ADDON_CANCEL_ERRORS.not_paid }
  }
  if (pendingCancelledKeys(i.existing).includes(i.key)) {
    return {
      ok: false,
      reason: "already_cancelled",
      error: `${addonName(i.key)} zaten dönem sonunda iptal edilecek.`,
    }
  }
  if (i.hasPendingOrder) return { ok: false, reason: "pending_order", error: ADDON_CANCEL_ERRORS.pending_order }
  return { ok: true, key: i.key, effectiveAt: end }
}

export type AddonResumeEligibilityInput = {
  isAccountWorkshop: boolean
  currentPeriodEnd: Date | null
  now: Date
  key: string
  hasPendingOrder: boolean
  existing: unknown
}

export type AddonResumeEligibility =
  | { ok: true; entry: AddonCancellationEntry }
  | {
      ok: false
      reason: "not_account" | "not_cancelled" | "pending_order" | "period_extended" | "already_effective"
      error: string
    }

/**
 * İptal geri alınabilir mi? Yalnız dönem bir yenilemeyle uzamadıysa
 * (`effectiveAt === currentPeriodEnd`) ve iptal henüz vadesine gelmediyse:
 * uzamışsa yenileme bu ek özellik olmadan ödenmiştir, geri almak onu bedelsiz uzatırdı.
 */
export function evaluateAddonResumeEligibility(i: AddonResumeEligibilityInput): AddonResumeEligibility {
  if (!i.isAccountWorkshop) return { ok: false, reason: "not_account", error: ADDON_CANCEL_ERRORS.not_account }
  const entry = parseAddonCancellations(i.existing).find((e) => e.key === i.key)
  if (!entry) return { ok: false, reason: "not_cancelled", error: ADDON_CANCEL_ERRORS.not_cancelled }
  if (entry.effectiveAt.getTime() <= i.now.getTime()) {
    return { ok: false, reason: "already_effective", error: ADDON_CANCEL_ERRORS.already_effective }
  }
  if (!i.currentPeriodEnd || i.currentPeriodEnd.getTime() !== entry.effectiveAt.getTime()) {
    return { ok: false, reason: "period_extended", error: ADDON_CANCEL_ERRORS.period_extended }
  }
  if (i.hasPendingOrder) {
    return { ok: false, reason: "pending_order", error: ADDON_CANCEL_ERRORS.pending_order_resume }
  }
  return { ok: true, entry }
}

/** Şube başına satılan kalem mi (katalog birimi)? `isPerBranchAddon` döngü olmasın diye burada yerel. */
function isPerBranchKey(key: string): boolean {
  return ADDON_CATALOG.find((a) => a.key === key)?.unit === "extraBranch"
}

export type DueCancellationPlan = {
  /** Vadesi gelmiş girdiler (hepsi listeden düşer). */
  due: AddonCancellationEntry[]
  /**
   * `paidAddons`'tan çıkacak anahtarlar (vadesi gelmiş VE hâlâ satın alınmış).
   * Ek şube girdisi burada YOKTUR (#1122): o, anahtarı ve özelliği değil yalnız hak
   * sayaçlarını düşürür (`dueBranchSlots`).
   */
  removeKeys: AddonOrderKey[]
  /** Hesabın tüm atölyelerinin `addons`'undan çıkacak özellikler; kalan ücretli anahtarların özellikleri korunur. */
  removeFeatures: AddonFeature[]
  /** Listede kalacak (vadesi gelmemiş) girdiler. */
  remaining: AddonCancellationEntry[]
  /** Girdi başına gerçekten kapanan özellikler (denetim kaydı); uygulanmayan anahtar boş liste. */
  removedFeaturesByKey: Partial<Record<AddonOrderKey, AddonFeature[]>>
  /** Vadesi gelmiş ek şube girdisi (#1122): `extraBranchSlots`/`paidBranchSlots` düşer, özellik açık kalır. */
  dueBranchSlots: AddonCancellationEntry | null
}

/**
 * Vadesi gelmiş iptallerin etkisi. Yalnız `paidAddons`'ta duran anahtarın
 * özellikleri kapatılır: listede olup satın alınmamış görünen bir girdi
 * (bozuk/eski veri) admin tanımlı bir özelliği silmez, yalnız listeden düşer.
 */
export function planDueCancellations(i: {
  entries: readonly AddonCancellationEntry[]
  now: Date
  paidAddons: readonly string[]
}): DueCancellationPlan {
  const due = i.entries.filter((e) => e.effectiveAt.getTime() <= i.now.getTime())
  const remaining = i.entries.filter((e) => e.effectiveAt.getTime() > i.now.getTime())
  const dueKeys = new Set(due.map((e) => e.key).filter((k) => !isPerBranchKey(k)))
  const removeKeys = [...dueKeys].filter((k) => i.paidAddons.includes(k))
  const keptPaid = i.paidAddons.filter((k) => !(removeKeys as readonly string[]).includes(k))
  const kept = new Set<AddonFeature>(addonKeyFeatures(keptPaid))
  const removeFeatures = addonKeyFeatures(removeKeys).filter((f) => !kept.has(f))
  const removedFeaturesByKey: Partial<Record<AddonOrderKey, AddonFeature[]>> = {}
  for (const key of dueKeys) {
    removedFeaturesByKey[key] = (removeKeys as readonly string[]).includes(key)
      ? addonKeyFeatures([key]).filter((f) => !kept.has(f))
      : []
  }
  const dueBranchSlots = due.find((e) => isPerBranchKey(e.key)) ?? null
  return { due, removeKeys, removeFeatures, remaining, removedFeaturesByKey, dueBranchSlots }
}

/** Vadesi gelmiş girdi var mı (cron ön süzgeci)? */
export function hasDueCancellation(value: unknown, now: Date): boolean {
  return parseAddonCancellations(value).some((e) => e.effectiveAt.getTime() <= now.getTime())
}

/** Ayarlar yüzeyi için iptal durumu (yalnız hesap atölyesinde dolu). */
export type AddonCancellationView = {
  key: AddonOrderKey
  effectiveAt: Date
  /** "İptali geri al" gösterilsin mi (dönem uzamadı, vade gelmedi; bekleyen sipariş sunucuda denetlenir). */
  resumable: boolean
}

export type BranchSlotCancelView = {
  /** Bugün dönem sonunda iptal edilebilecek en çok ücretli hak; bekleyen iptal varken 0. */
  cancellable: number
  /** Bekleyen ek şube iptali (adet ücretli hakka çekilmiş); yoksa null. */
  pending: { quantity: number; effectiveAt: Date; resumable: boolean } | null
}

export type AddonCancelState = {
  /** "Dönem sonunda iptal et" gösterilecek anahtarlar. */
  cancellable: SelfCancellableAddonKey[]
  /** Hesap lisansı anahtarlarının bekleyen iptalleri (ek şube girdisi `branchSlots`'ta). */
  pending: AddonCancellationView[]
  /** Ek şube hakkı iptali (#1122). */
  branchSlots: BranchSlotCancelView
}

/** "İptali geri al" onayının hedefi (#1219): anahtar, geri alınacak adet ve yenileme tarihi. */
export type AddonResumeTarget = { key: AddonOrderKey; quantity: number; effectiveAt: Date }

/**
 * Satırdaki "İptali geri al" onayına ne gösterileceği (#1219). Yalnız bekleyen
 * iptal geri alınabiliyorsa dolu: ek şube hakkı adetini `branchSlots.pending`ten,
 * hesap lisansı anahtarları 1 adetle `pending`ten alır; aksi halde null.
 */
export function addonResumeTarget(state: AddonCancelState | undefined, key: string): AddonResumeTarget | null {
  if (!state) return null
  if (key === "multiBranch") {
    const pending = state.branchSlots.pending
    if (!pending?.resumable) return null
    return { key: "multiBranch", quantity: pending.quantity, effectiveAt: pending.effectiveAt }
  }
  const pending = state.pending.find((p) => p.key === key)
  if (!pending?.resumable) return null
  return { key: pending.key, quantity: 1, effectiveAt: pending.effectiveAt }
}

export const EMPTY_ADDON_CANCEL_STATE: AddonCancelState = {
  cancellable: [],
  pending: [],
  branchSlots: { cancellable: 0, pending: null },
}

/**
 * Satırların iptal/geri alma eylemleri. Bekleyen sipariş burada ELENMEZ: düğme
 * görünür kalır, sunucu nedenini söyler (sessizce kaybolan düğme kafa karıştırır).
 */
export function buildAddonCancelState(i: {
  isAccountWorkshop: boolean
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  paidAddons: readonly string[]
  addons: readonly string[]
  addonCancellations: unknown
  /**
   * Ek şube satırının durumu (#1122, `buildBranchSlotCancelView`). Döngü olmasın
   * diye (`branch-slots.ts` bu modülü içe aktarır) çağıran hesaplar.
   */
  branchSlots: BranchSlotCancelView
  now: Date
}): AddonCancelState {
  if (!i.isAccountWorkshop) return EMPTY_ADDON_CANCEL_STATE
  const base = { isAccountWorkshop: true, now: i.now, hasPendingOrder: false, existing: i.addonCancellations }
  const cancellable = SELF_CANCELLABLE_ADDON_KEYS.filter(
    (key) =>
      evaluateAddonCancelEligibility({
        ...base,
        key,
        subscriptionStatus: i.subscriptionStatus,
        currentPeriodEnd: i.currentPeriodEnd,
        paidAddons: i.paidAddons,
        addons: i.addons,
      }).ok,
  )
  // Vadesi geçmiş (uygulanmayı bekleyen) ya da artık satın alınmamış girdi
  // "İptal edilecek" diye gösterilmez; ilk faturalama işlemi / cron onu temizler.
  // Ek şube girdisi burada listelenmez: satır onu `branchSlots` ile adetli gösterir.
  const pending = parseAddonCancellations(i.addonCancellations)
    .filter(
      (entry) =>
        !isPerBranchKey(entry.key) && entry.effectiveAt.getTime() > i.now.getTime() && i.paidAddons.includes(entry.key),
    )
    .map((entry) => ({
      key: entry.key,
      effectiveAt: entry.effectiveAt,
      resumable: evaluateAddonResumeEligibility({ ...base, key: entry.key, currentPeriodEnd: i.currentPeriodEnd }).ok,
    }))
  return { cancellable, pending, branchSlots: i.branchSlots }
}
