import { CYCLE_DAYS, DAY_MS } from "@/lib/billing/proration"
import {
  currentPaidBranchSlots,
  effectivePaidBranchSlots,
  MAX_EXTRA_BRANCH_SLOTS,
  maxPurchasableBranchSlots,
} from "@/lib/billing/branch-slots"
import { hasFeature, normalizeAddons, type AddonFeature, type PlanTier } from "@/lib/plan"
import { ADDON_CATALOG, getPlanPackage } from "@/lib/plans-catalog"
import { parseAddonCancellations, pendingCancelledKeys, planDueCancellations, serializeAddonCancellations } from "@/lib/billing/addon-cancellation"
import {
  ADDON_ORDER_KEYS,
  hasAllAddonKeyFeatures,
  isAddonOrderKey,
  paidAddonOrderKeys,
  type AddonOrderKey,
} from "@/lib/billing/addon-paid"
import type { BillingCycle } from "@prisma/client"

// Anahtar kümesi yaprak modülde (#1204); çağrı yerleri değişmesin diye buradan da dışa verilir.
export { ADDON_ORDER_KEYS, isAddonOrderKey, type AddonOrderKey }

/**
 * Ek özellik tutarı gösterimi (satır, pencere, kilit yüzeyi): tam liralar
 * kuruşsuz ("₺399", "₺3.990"), kuruş yalnız sıfır değilse ("₺212,80").
 */
export function formatAddonMinor(minor: number): string {
  const whole = minor % 100 === 0
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(minor / 100)
}

export type AddonOrderItem = { key: AddonOrderKey; quantity: number }
export type AddonOrderLine = {
  key: AddonOrderKey
  name: string
  quantity: number
  /** Dönem içi orantılı birim tutar (kuruş). */
  unitAmountMinor: number
  /** unitAmountMinor × quantity (kuruş). */
  amountMinor: number
}

function catalogItem(key: AddonOrderKey) {
  const item = ADDON_CATALOG.find((a) => a.key === key)
  if (!item) throw new Error(`Bilinmeyen ek özellik: ${key}`)
  return item
}

/** Tam dönem fiyatı, kuruş. Fiyatı olmayan kalem için fırlatır. */
export function getAddonPriceMinor(key: AddonOrderKey, cycle: BillingCycle): number {
  const item = catalogItem(key)
  const lira = cycle === "yearly" ? item.yearlyPrice : item.monthlyPrice
  if (lira === null) throw new Error(`Ek özellik fiyatlanmadı: ${key}`)
  return Math.round(lira * 100)
}

/**
 * Mevcut dönemin kalan kısmı için orantılı tutar (kuruş). Kalan süre tam güne
 * YUKARI yuvarlanır (en az 1 gün), oran en fazla 1; tutar tam kuruşa
 * Math.ceil ile yuvarlanır (müşteri lehine değil, eksik tahsilat olmasın diye).
 */
export function computeAddonProrationMinor(i: {
  fullAmountMinor: number
  cycle: BillingCycle
  currentPeriodEnd: Date
  now: Date
}): number {
  const remainingMs = i.currentPeriodEnd.getTime() - i.now.getTime()
  if (remainingMs <= 0) throw new Error("Dönem sonu geçmiş; orantılı tutar hesaplanamaz.")
  const days = Math.max(1, Math.ceil(remainingMs / DAY_MS))
  const fraction = Math.min(1, days / CYCLE_DAYS[i.cycle])
  return Math.ceil(i.fullAmountMinor * fraction)
}

export function priceAddonOrder(i: {
  items: readonly AddonOrderItem[]
  cycle: BillingCycle
  currentPeriodEnd: Date
  now: Date
}): { lines: AddonOrderLine[]; amountMinor: number; fullCycleAmountMinor: number } {
  const lines: AddonOrderLine[] = []
  let amountMinor = 0
  let fullCycleAmountMinor = 0
  for (const item of i.items) {
    const full = getAddonPriceMinor(item.key, i.cycle)
    const unit = computeAddonProrationMinor({
      fullAmountMinor: full,
      cycle: i.cycle,
      currentPeriodEnd: i.currentPeriodEnd,
      now: i.now,
    })
    const amount = unit * item.quantity
    lines.push({
      key: item.key,
      name: catalogItem(item.key).name,
      quantity: item.quantity,
      unitAmountMinor: unit,
      amountMinor: amount,
    })
    amountMinor += amount
    fullCycleAmountMinor += full * item.quantity
  }
  return { lines, amountMinor, fullCycleAmountMinor }
}

/** Json sütunundan toleranslı okuma; bozuk girdiler düşer. */
export function parseAddonOrderLines(value: unknown): AddonOrderLine[] {
  if (!Array.isArray(value)) return []
  const out: AddonOrderLine[] = []
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue
    const r = raw as Record<string, unknown>
    if (!isAddonOrderKey(r.key)) continue
    const { name, quantity, unitAmountMinor, amountMinor } = r
    if (typeof name !== "string") continue
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue
    if (typeof unitAmountMinor !== "number" || !Number.isFinite(unitAmountMinor)) continue
    if (typeof amountMinor !== "number" || !Number.isFinite(amountMinor)) continue
    out.push({ key: r.key, name, quantity, unitAmountMinor, amountMinor })
  }
  return out
}

export function addonFeaturesFor(keys: readonly AddonOrderKey[]): AddonFeature[] {
  const set = new Set<AddonFeature>()
  for (const key of keys) for (const f of catalogItem(key).features) set.add(f)
  return [...set]
}

/** Kalem etiketi: adet birden fazlaysa "Ad × n". */
export function addonLineLabel(l: { name: string; quantity: number }): string {
  return l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name
}

/**
 * Paket siparişine (yeni/yenileme/yükseltme) eklenen ek özellik kalemleri (#1049):
 * hesapta satın alınmış anahtarlar TAM dönem fiyatıyla, adet 1, orantısız.
 * Şube başına satılan kalem anahtardan DEĞİL `paidBranchSlots`'tan gelir (#1087):
 * `paidBranchSlots > 0` ise `multiBranch` kalemi `quantity = paidBranchSlots`.
 * Tanımlı (admin/eski) haklar ücretsizdir, bu sayıya girmez.
 */
export function priceRenewalAddonLines(i: {
  keys: readonly string[]
  cycle: BillingCycle
  paidBranchSlots?: number
}): AddonOrderLine[] {
  const wanted = new Set(i.keys.filter(isAddonOrderKey))
  const lines: AddonOrderLine[] = []
  for (const key of ADDON_ORDER_KEYS) {
    if (!wanted.has(key) || isPerBranchAddon(key)) continue
    const item = catalogItem(key)
    const price = i.cycle === "yearly" ? item.yearlyPrice : item.monthlyPrice
    if (price === null) continue
    const amount = getAddonPriceMinor(key, i.cycle)
    lines.push({ key, name: item.name, quantity: 1, unitAmountMinor: amount, amountMinor: amount })
  }
  const slots = i.paidBranchSlots ?? 0
  if (slots > 0) {
    const unit = getAddonPriceMinor("multiBranch", i.cycle)
    lines.push({
      key: "multiBranch",
      name: catalogItem("multiBranch").name,
      quantity: slots,
      unitAmountMinor: unit,
      amountMinor: unit * slots,
    })
  }
  return lines
}

/** Siparişin paket ve ek özellik payı (kuruş). Eski siparişler tümüyle paket sayılır. */
export function getOrderAmountSplit(o: {
  type: string
  amountMinor: number
  addonLines?: unknown
}): { packageAmountMinor: number; addonAmountMinor: number } {
  if (o.type === "addon") return { packageAmountMinor: 0, addonAmountMinor: o.amountMinor }
  const addon = parseAddonOrderLines(o.addonLines).reduce((sum, l) => sum + l.amountMinor, 0)
  return { packageAmountMinor: Math.max(0, o.amountMinor - addon), addonAmountMinor: addon }
}

/**
 * Admin bir ek özelliğin özelliklerinden birini kapattığında o anahtar
 * `paidAddons`'ta kalmaz; sonraki yenilemede tahsil edilmez.
 */
export function paidAddonKeysAfterFeatureChange(
  paidAddons: readonly AddonOrderKey[],
  addons: readonly AddonFeature[],
): AddonOrderKey[] {
  const have = new Set(addons)
  return paidAddons.filter((key) => hasAllAddonKeyFeatures(key, have))
}

/**
 * Hesapta bugün ücretli olan anahtarlar (iptal girdisinden bağımsız): `paidAddons`
 * içinde olup özellikleri hâlâ açık olanlar. `vinLookup` yalnız `addons`
 * `vinLookup` ve `partsCatalog`'u birlikte taşıyorsa kalır. Yenileme
 * (`effectivePaidAddonKeys`) ve admin ek özellik MRR'ı aynı süzgeci kullanır (#1181).
 */
export function currentPaidAddonKeys(workshop: {
  paidAddons: readonly string[]
  addons: readonly string[]
}): AddonOrderKey[] {
  return paidAddonOrderKeys(workshop.paidAddons, workshop.addons)
}

/**
 * Yenilemede tahsil edilecek anahtarlar (#1049): `paidAddons` içinde olup
 * özellikleri hâlâ açık olanlar. Senkron öncesi admin tarafından kapatılmış
 * satın alınmış bir ek özellik tahsil edilmez / yeniden açılmaz. Sunucu ve
 * istemci yüzeyleri aynı süzgeci kullanır.
 */
export function effectivePaidAddonKeys(workshop: {
  paidAddons: readonly string[]
  addons: readonly string[]
  /**
   * #1052: dönem sonunda iptal edilecek anahtarlar yenilemede tahsil edilmez.
   * Bilerek zorunlu: alanı seçmeyi unutan çağıran iptal edilmiş özelliği tahsil ederdi.
   */
  addonCancellations: unknown
}): AddonOrderKey[] {
  const cancelled = new Set<string>(pendingCancelledKeys(workshop.addonCancellations))
  return currentPaidAddonKeys(workshop).filter((key) => !cancelled.has(key))
}

/**
 * Yenilemenin ek özellik girdilerini okuyan hesap satırı (#1181). `addonCancellations`
 * bilerek zorunlu: alanı seçmeyi unutan çağıran iptal edilmiş kalemi gelir sayardı.
 */
export type RenewalAddonRow = {
  paidAddons: readonly string[]
  addons: readonly string[]
  paidBranchSlots: number
  extraBranchSlots: number
  /** Hesabın ham `addonCancellations` Json değeri; bozuk girdi yok sayılır. */
  addonCancellations: unknown
}

/** `priceRenewalAddonLines`'a giren ek özellik anahtarları ve ücretli ek şube hakkı. */
export type RenewalAddonInputs = { keys: AddonOrderKey[]; paidBranchSlots: number }

/**
 * Hesapta bugün ücretli olan ek özellik girdileri (iptaller düşülmeden): özellik
 * süzgecinden geçmiş anahtarlar (`currentPaidAddonKeys`) ve `multiBranch` açık
 * değilse 0, açıksa limite çekilmiş ücretli hak (`currentPaidBranchSlots`).
 * Admin "Ek özellik MRR"ının (gerçekleşen) tek kaynağı (#1181).
 */
export function currentRenewalAddonInputs(workshop: RenewalAddonRow): RenewalAddonInputs {
  return { keys: currentPaidAddonKeys(workshop), paidBranchSlots: currentPaidBranchSlots(workshop) }
}

/**
 * Bir sonraki yenilemede tahsil edilecek ek özellik girdileri: dönem sonunda
 * iptal edilecek anahtarlar ve hak düşülmüş hâli (`effectivePaidAddonKeys`,
 * `effectivePaidBranchSlots`). Yenileme siparişi ve admin "İptaller sonrası"
 * MRR'ı aynı girdiyi kullanır (#1181).
 */
export function effectiveRenewalAddonInputs(workshop: RenewalAddonRow): RenewalAddonInputs {
  return { keys: effectivePaidAddonKeys(workshop), paidBranchSlots: effectivePaidBranchSlots(workshop) }
}

/**
 * Bekleyen sipariş metinlerinde "teyit edilince … aktifleşecek" öznesi. Paket
 * siparişi ek özellik satırı taşıyorsa (#1053) ikisi birlikte anılır.
 */
export function pendingOrderActivationSubject(o: { type?: string | null; addonLines?: unknown }): string {
  if (o.type === "addon") return "ek özelliğiniz"
  return parseAddonOrderLines(o.addonLines).length > 0 ? "paketiniz ve ek özellikleriniz" : "paketiniz"
}

export function describeBillingOrder(o: {
  type: string
  planTier: string
  billingCycle: "monthly" | "yearly"
  addonLines?: unknown
  amountMinor?: number
}): { title: string; cycleLabel: string; lines: { label: string; amountMinor: number | null }[] } {
  const cycleLabel = o.billingCycle === "yearly" ? "Yıllık" : "Aylık"
  if (o.type === "addon") {
    const addon = parseAddonOrderLines(o.addonLines)
    return {
      title: addon.length === 1 ? `Ek özellik: ${addonLineLabel(addon[0])}` : "Ek özellik",
      cycleLabel,
      lines: addon.map((l) => ({ label: addonLineLabel(l), amountMinor: l.amountMinor })),
    }
  }
  const name = getPlanPackage(o.planTier as Parameters<typeof getPlanPackage>[0])?.name ?? o.planTier
  // "Servis Paketi" / "Paket + ek özellikler" zaten "paket" içerir — "Servis Paketi paketi" yazma.
  const packageTitle = /paket/i.test(name) ? name : `${name} paketi`
  const addon = parseAddonOrderLines(o.addonLines)
  if (addon.length === 0) {
    return { title: packageTitle, cycleLabel, lines: [{ label: packageTitle, amountMinor: null }] }
  }
  const addonSum = addon.reduce((sum, l) => sum + l.amountMinor, 0)
  return {
    title: `${packageTitle} + ek özellikler`,
    cycleLabel,
    lines: [
      {
        label: packageTitle,
        amountMinor: o.amountMinor === undefined ? null : Math.max(0, o.amountMinor - addonSum),
      },
      ...addon.map((l) => ({ label: addonLineLabel(l), amountMinor: l.amountMinor as number | null })),
    ],
  }
}

/** Ek özellik ödemesi/aktivasyonu için paket dönemi açık mı (ücretli, bitmemiş)? */
export function isAddonPeriodOpen(
  account: { subscriptionStatus: string | null; currentPeriodEnd: Date | null } | null,
  now: Date,
): boolean {
  return (
    !!account &&
    account.subscriptionStatus === "active" &&
    !!account.currentPeriodEnd &&
    account.currentPeriodEnd.getTime() > now.getTime()
  )
}

/**
 * İlk satın almada (ya da dönemi bitmiş paketi yeniden alırken) paketle aynı
 * ödemeye eklenebilecek ek özellikler (#1053): satılan, yayında ve hesap
 * lisansı olanlar. Şube başına satılan kalem (ek şube) anahtar olarak burada
 * yoktur: adetlidir, sipariş girdisinde ayrı bir sayı (`branchSlots`) olarak
 * gelir ve aktivasyonda `billingSnapshot.addedBranchSlots` ile hak olarak açılır
 * (#1121, `evaluateFirstPurchaseBranchSlots`).
 */
export const FIRST_PURCHASE_ADDON_KEYS: readonly AddonOrderKey[] = ADDON_ORDER_KEYS.filter((key) => {
  const item = ADDON_CATALOG.find((a) => a.key === key)
  return !!item && item.purchasable && item.shipped && item.unit === "account"
})

export type FirstPurchaseAddonInput = {
  isAccountWorkshop: boolean
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  addons: readonly string[]
  paidAddons: readonly string[]
  /** #1052: dönem sonu iptal girdileri; uygulanmamış olsa da sahipliği düşürür. */
  addonCancellations: unknown
  now: Date
}

/**
 * Sahiplik için iptal girdilerinin uygulanmış hâli (#1052). Vadesi gelmiş
 * girdi ve dönem kapalıyken HER girdi uygulanmış sayılır (girdi `effectiveAt`
 * = eski dönem sonu; uygulama henüz koşmamış olabilir). Kalan ücretli anahtarla
 * paylaşılan özellik `planDueCancellations` kuralıyla korunur.
 */
function withCancellationsProjected(i: FirstPurchaseAddonInput): {
  addons: readonly string[]
  paidAddons: readonly string[]
  addonCancellations: unknown
} {
  const entries = parseAddonCancellations(i.addonCancellations)
  if (entries.length === 0) return i
  const periodOpen = isAddonPeriodOpen({ subscriptionStatus: i.subscriptionStatus, currentPeriodEnd: i.currentPeriodEnd }, i.now)
  // Dönem kapalıysa en geç girdiyi de kapsayan an: hepsi vadesi gelmiş sayılır.
  const asOf = periodOpen
    ? i.now
    : new Date(Math.max(i.now.getTime(), ...entries.map((e) => e.effectiveAt.getTime())))
  const plan = planDueCancellations({ entries, now: asOf, paidAddons: i.paidAddons })
  const removedKeys = new Set<string>(plan.removeKeys)
  const removedFeatures = new Set<string>(Object.values(plan.removedFeaturesByKey).flat())
  return {
    addons: i.addons.filter((f) => !removedFeatures.has(f)),
    paidAddons: i.paidAddons.filter((k) => !removedKeys.has(k)),
    addonCancellations: serializeAddonCancellations(plan.remaining),
  }
}

/**
 * Hesapta gerçekten açık mı: özelliklerinin hepsi `addons`'ta (admin tanımı
 * ya da satın alma) veya yenilemede tahsil edilen satın alınmış anahtar.
 * Deneme erişimi (`TRIAL_INCLUDES_ADDONS`) sahiplik SAYILMAZ — bu yüzden
 * `hasWorkshopFeature` kullanılmaz; denemedeki hesap tam da hedef kullanıcıdır.
 */
function ownsAddon(key: AddonOrderKey, input: FirstPurchaseAddonInput): boolean {
  const i = withCancellationsProjected(input)
  const have = new Set(normalizeAddons(i.addons))
  if (addonFeaturesFor([key]).every((f) => have.has(f))) return true
  return effectivePaidAddonKeys(i).includes(key)
}

/**
 * Paket satın alımında seçtirilecek ek özellikler (#1053). Şubede ve açık
 * ücretli dönemde boş (o durumda ek özellik Ayarlar → Paketler'den orantılı
 * alınır); hesapta zaten açık olanlar (tanımlı/ücretli) sunulmaz.
 */
export function offerableFirstPurchaseAddonKeys(i: FirstPurchaseAddonInput): AddonOrderKey[] {
  if (!i.isAccountWorkshop) return []
  if (isAddonPeriodOpen({ subscriptionStatus: i.subscriptionStatus, currentPeriodEnd: i.currentPeriodEnd }, i.now)) {
    return []
  }
  return FIRST_PURCHASE_ADDON_KEYS.filter((key) => !ownsAddon(key, i))
}

/**
 * Sunulan anahtarlardan denemede zaten açık olanlar ("Denemede açık —
 * paketle birlikte kapanır" ipucu). Yalnız erişimi süren denemede dolu.
 */
export function trialOpenAddonKeys(
  keys: readonly AddonOrderKey[],
  plan: { isTrialing: boolean; hasAccess: boolean; accessTier: PlanTier },
): AddonOrderKey[] {
  if (!plan.isTrialing || !plan.hasAccess) return []
  return keys.filter((key) => addonFeaturesFor([key]).every((f) => hasFeature(plan.accessTier, f)))
}

export type PackageAddonSelection = { ok: true; keys: AddonOrderKey[] } | { ok: false; error: string }

/**
 * Paket siparişinde istemcinin seçtiği ek özellikleri sunucuda doğrular
 * (#1053). İstemci yalnız anahtar gönderir; tutar burada değil
 * `priceRenewalAddonLines`'ta katalogdan hesaplanır. Seçim yoksa her durumda geçer.
 */
export function evaluatePackageAddonSelection(
  i: FirstPurchaseAddonInput & { selected: readonly string[] },
): PackageAddonSelection {
  if (i.selected.length === 0) return { ok: true, keys: [] }
  if (!i.isAccountWorkshop) return { ok: false, error: "Ek özellikler ana şubeden satın alınır." }
  if (isAddonPeriodOpen({ subscriptionStatus: i.subscriptionStatus, currentPeriodEnd: i.currentPeriodEnd }, i.now)) {
    return { ok: false, error: "Ek özellikleri açık dönemde Ayarlar → Paketler’den satın alın." }
  }
  const wanted = new Set<AddonOrderKey>()
  for (const raw of i.selected) {
    if (!isAddonOrderKey(raw) || !FIRST_PURCHASE_ADDON_KEYS.includes(raw)) {
      return { ok: false, error: "Bu ek özellik şu an satın alınamaz." }
    }
    if (ownsAddon(raw, i)) return { ok: false, error: `${catalogItem(raw).name} zaten hesabınızda açık.` }
    wanted.add(raw)
  }
  return { ok: true, keys: FIRST_PURCHASE_ADDON_KEYS.filter((key) => wanted.has(key)) }
}

/**
 * Paket siparişinde fiyatlanacak ek özellik anahtarları (#1053): hesapta zaten
 * ücretli olanlar (yenilenir) + bu siparişte doğrulanmış seçim. Tekrarsız ve
 * katalog sırasında döner; çift kalem / çift tahsilat oluşmaz.
 */
export function packageOrderAddonKeys(
  paidKeys: readonly AddonOrderKey[],
  selectedKeys: readonly AddonOrderKey[],
): AddonOrderKey[] {
  const wanted = new Set<AddonOrderKey>([...paidKeys, ...selectedKeys])
  return ADDON_ORDER_KEYS.filter((key) => wanted.has(key))
}

/**
 * Paket siparişinin ek özellik kalemlerinin TEK üreticisi (#1203): sunucu
 * (`createBillingOrder`) ve önizleme (satın alma sihirbazı, paket yönetimi)
 * aynı fonksiyonu çağırır, tahsil edilen tutar ile gösterilen tutar ayrışamaz.
 * Yenilenen ücretli anahtarlar + bu siparişte seçilenler `packageOrderAddonKeys`
 * ile birleşir; tek `multiBranch` kalemi = yenilenen ücretli hak + eklenen hak
 * (#1121). Bilinmeyen anahtarlar sessizce düşer.
 */
export function priceRenewalOrderAddonLines(i: {
  renewal: { keys: readonly string[]; paidBranchSlots: number }
  selectedKeys: readonly string[]
  addedBranchSlots: number
  cycle: BillingCycle
}): AddonOrderLine[] {
  return priceRenewalAddonLines({
    keys: packageOrderAddonKeys(i.renewal.keys.filter(isAddonOrderKey), i.selectedKeys.filter(isAddonOrderKey)),
    cycle: i.cycle,
    paidBranchSlots: i.renewal.paidBranchSlots + i.addedBranchSlots,
  })
}

/** Adet yalnız şube başına satılan kalemlerde birden fazla olabilir; hesap
 *  lisansı (`unit: "account"`) tek adettir. Birim katalogdan türetilir. */
export function isPerBranchAddon(key: AddonOrderKey): boolean {
  return catalogItem(key).unit === "extraBranch"
}

export type AddonOrderEligibilityInput = {
  isAccountWorkshop: boolean
  subscriptionStatus: string | null
  currentPeriodEnd: Date | null
  now: Date
  items: readonly { key: AddonOrderKey; owned: boolean; quantity: number }[]
  /** Hesabın tanımlı ek şube hakkı; üst sınır kontrolü için. */
  extraBranchSlots: number
  /** Dönem sonunda iptal edilecek ücretli ek şube hakkı (#1122, `pendingBranchSlotCancellation`). */
  pendingBranchSlotCancellation: number
  /** Engelleyen bekleyen sipariş: kendi atölyesi, aynı vergi no'lu başka atölye ya da yok. */
  pending: "own" | "tax" | null
}

export type AddonOrderEligibility =
  | { ok: true }
  | {
      ok: false
      reason: "not_account" | "no_open_period" | "not_purchasable" | "already_owned" | "slot_limit" | "branch_cancel_pending" | "pending_own" | "pending_tax"
      error: string
    }

/** Ek özellik siparişi verilebilir mi? Saf karar; DB okumaları çağıranda. */
export function evaluateAddonOrderEligibility(i: AddonOrderEligibilityInput): AddonOrderEligibility {
  if (!i.isAccountWorkshop) {
    return { ok: false, reason: "not_account", error: "Ek özellikler ana şubeden satın alınır." }
  }
  if (!isAddonPeriodOpen({ subscriptionStatus: i.subscriptionStatus, currentPeriodEnd: i.currentPeriodEnd }, i.now)) {
    return {
      ok: false,
      reason: "no_open_period",
      error: "Ek özellik almak için önce geçerli bir Servis Paketi dönemi gerekir.",
    }
  }
  for (const item of i.items) {
    const catalog = ADDON_CATALOG.find((a) => a.key === item.key)
    if (!catalog?.purchasable) {
      return { ok: false, reason: "not_purchasable", error: "Bu ek özellik şu an satın alınamaz." }
    }
    if (isPerBranchAddon(item.key)) {
      // Bekleyen iptal varken yeni hak alınmaz: yenileme kalemi iptal adedini düşer,
      // yeni hak onunla karışırdı; önce iptal geri alınır (#1122).
      if (i.pendingBranchSlotCancellation > 0) {
        return {
          ok: false,
          reason: "branch_cancel_pending",
          error: "Bekleyen ek şube hakkı iptaliniz var. Yeni hak almak için önce iptali geri alın.",
        }
      }
      // Şube başına kalemde "zaten açık" yoktur: hak adet adet eklenir, tek sınır 20.
      const max = maxPurchasableBranchSlots(i.extraBranchSlots)
      if (item.quantity > max) {
        return {
          ok: false,
          reason: "slot_limit",
          error: `En fazla ${MAX_EXTRA_BRANCH_SLOTS} ek şube hakkı alınabilir; şu an en çok ${max} adet ekleyebilirsiniz.`,
        }
      }
      continue
    }
    if (item.owned) {
      return { ok: false, reason: "already_owned", error: `${catalog.name} zaten hesabınızda açık.` }
    }
  }
  if (i.pending === "own") {
    return {
      ok: false,
      reason: "pending_own",
      error: "Zaten bekleyen bir talebiniz var. Ödemeniz onaylanana kadar yeni bir talep oluşturamazsınız.",
    }
  }
  if (i.pending === "tax") {
    return {
      ok: false,
      reason: "pending_tax",
      error: "Bu vergi/TC kimlik numarasına ait bekleyen bir talep zaten var.",
    }
  }
  return { ok: true }
}

const LIVE_TXN_STATUSES = new Set(["initiated", "callback_received", "completed"])

/**
 * Paket dönemi bitmiş ve canlı kart işlemi olmayan bekleyen ek özellik siparişi
 * artık tamamlanamaz (aktivasyon PERIOD_ENDED ile reddeder); yenilemeyi ve yeni
 * siparişi engellememeli. Canlı/tamamlanmış işlemi olan sipariş iptal EDİLMEZ:
 * para çekilmiş olabilir, ilgili akış çözmeli.
 */
export function isReleasableExpiredAddonOrder(
  order: { type: string; status: string },
  workshopPeriodEnd: Date | null,
  txns: ReadonlyArray<{ status: string }>,
  now: Date,
): boolean {
  if (order.type !== "addon" || order.status !== "pending_payment") return false
  if (workshopPeriodEnd && workshopPeriodEnd.getTime() > now.getTime()) return false
  return !txns.some((t) => LIVE_TXN_STATUSES.has(t.status))
}
