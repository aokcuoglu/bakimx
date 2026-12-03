import { planActionState } from "./plan-change"
import { getSeatLimit, hasFeature, normalizeAddons, type PlanTier } from "@/lib/plan"
import { ADDON_CATALOG, SERVICE_PACKAGE, isAddonLive, type AddonCatalogItem } from "@/lib/plans-catalog"

/**
 * Dönemi süren eski paketin "Paketi yönet" bilgi durumu (#1406). Ödenmiş dönem
 * açıkken Servis Paketi'ne geçiş kapalıdır ({@link planActionState} "blocked");
 * diyalog onay/fatura alanı yerine dönem sonunda neyin değişeceğini anlatır.
 * Saf ve istemci-güvenli: veritabanına ya da sunucu modülüne dokunmaz.
 */
export type LegacyPlanManageInfo = {
  periodEnd: Date
  /** Bugün paketle açık, Servis Paketi'ne dahil olmayan ve hesaba ayrıca tanımlı olmayan ek özellikler. */
  closingAddons: {
    key: AddonCatalogItem["key"]
    name: string
    monthlyPrice: number | null
    yearlyPrice: number | null
    unit: "account" | "extraBranch"
  }[]
  /** Dönem sonunda yeni şube açma hakkı kapanır mı (Çoklu şube hesaba tanımlı değil). */
  branchCreationCloses: boolean
  seats: { current: number; next: number }
}

export function legacyPlanManageInfo(input: {
  ownedTier: PlanTier | null | undefined
  currentPeriodEnd: Date | string | null | undefined
  addons: readonly string[] | null | undefined
  extraSeats?: number
  now?: Date
}): LegacyPlanManageInfo | null {
  const { ownedTier, currentPeriodEnd } = input
  const state = planActionState({ ownedTier, currentPeriodEnd, packageTier: SERVICE_PACKAGE.tier, now: input.now })
  if (state !== "blocked" || !ownedTier || currentPeriodEnd == null) return null

  const owned = normalizeAddons(input.addons)
  const closingAddons = ADDON_CATALOG.filter(isAddonLive)
    .filter((addon) =>
      addon.features.some(
        (feature) =>
          hasFeature(ownedTier, feature) && !hasFeature(SERVICE_PACKAGE.tier, feature) && !owned.includes(feature),
      ),
    )
    .map(({ key, name, monthlyPrice, yearlyPrice, unit }) => ({ key, name, monthlyPrice, yearlyPrice, unit }))

  return {
    periodEnd: new Date(currentPeriodEnd),
    closingAddons,
    branchCreationCloses: closingAddons.some((addon) => addon.key === "multiBranch"),
    seats: {
      current: getSeatLimit(ownedTier, input.extraSeats),
      next: getSeatLimit(SERVICE_PACKAGE.tier, input.extraSeats),
    },
  }
}

export const LEGACY_PLAN_INFO_TITLE = "Paketi yönet"

export const LEGACY_PLAN_INFO_DESCRIPTION = "Mevcut paketiniz dönem sonuna kadar değişmeden devam eder."

/** `dateLabel` çağıranda `formatTrLongDate` ile biçimlenir. */
export function legacyPlanPeriodLine(dateLabel: string): string {
  return `Mevcut paketiniz ${dateLabel} tarihine kadar sürer. Bu tarihten sonra Servis Paketi'ni satın alarak devam edersiniz; şimdi yapmanız gereken bir işlem yok.`
}

export const LEGACY_CLOSING_ADDONS_HEADING = "Dönem sonunda kapanacak ek özellikler"

export const LEGACY_CLOSING_ADDONS_NOTE =
  "Bu özellikler bugün paketinizle açık. Servis Paketi'ne dahil değildir; paketle birlikte ya da sonradan ayrıca satın alınabilir."

export const LEGACY_CLOSING_ADDONS_EMPTY =
  "Kapanacak ek özellik yok; açık ek özellikleriniz hesabınıza tanımlı ve Servis Paketi'nde de açık kalır."

/** Çoklu şube hesaba tanımlı: şube tarafında değişiklik yok. */
export const LEGACY_BRANCH_NOTE_KEEPS = "Çoklu şube hesabınıza tanımlı; şubeleriniz ve şube haklarınız değişmez."

/** Çoklu şube paketle açık: açık şubeler kalır, yeni şube açma kapanır. */
export const LEGACY_BRANCH_NOTE_CLOSES =
  "Açık şubeleriniz kapatılmaz; ana şubenin paketiyle çalışmaya devam eder. Yeni şube açmak için Çoklu şube ek özelliği gerekir."

/** Çoklu şube paketle açık ama hiç ek şube açılmamış. */
export const LEGACY_BRANCH_NOTE_CLOSES_NO_BRANCHES = "Yeni şube açmak için Çoklu şube ek özelliği gerekir."

export const LEGACY_PERIOD_END_LOCK_NOTE =
  "Dönem bittiğinde paket satın alınana kadar ana şube ve tüm şubeler kullanıma kapanır."

export const LEGACY_NO_REFUND_NOTE = "Ödenmiş döneme ait ücret iade edilmez."

export type LegacySeatOverflow = {
  used: number
  limit: number
  deactivatedUsers: number
  revokedInvites: number
}

/**
 * Servis Paketi satın alınırken `selectSeatAdjustment`'in uygulayacağı koltuk
 * düşüşünün sayısal özeti (#1432). Aritmetik onunla birebir aynıdır: önce aktif
 * kullanıcılar sınıra kadar kalır, bekleyen davetler yalnız kalan koltuğu doldurur.
 * Aşım yoksa null.
 */
export function legacySeatOverflow(input: {
  activeUsers: number
  pendingInvites: number
  limit: number
}): LegacySeatOverflow | null {
  const limit = Math.max(0, input.limit)
  const activeUsers = Math.max(0, input.activeUsers)
  const pendingInvites = Math.max(0, input.pendingInvites)
  const deactivatedUsers = Math.max(0, activeUsers - limit)
  const revokedInvites = Math.max(0, pendingInvites - Math.max(0, limit - activeUsers))
  if (deactivatedUsers === 0 && revokedInvites === 0) return null
  return { used: activeUsers + pendingInvites, limit, deactivatedUsers, revokedInvites }
}

export const LEGACY_SEAT_OVERFLOW_TITLE = "Kullanıcı hakkı aşılıyor"

/** İlk paragraf: kullanım ve yeni hak. Kullanıcı hakkı = aktif kullanıcı + bekleyen davet. */
export function legacySeatOverflowUsageLine(overflow: LegacySeatOverflow): string {
  return `Şu an ${overflow.used} kullanıcı hakkı kullanılıyor (aktif kullanıcılar ve bekleyen davetler). Servis Paketi ${overflow.limit} kullanıcıyla gelir.`
}

/** İkinci paragraf: kimin kalacağı ve neyin kapanacağı; sıfır olan parça yazılmaz. Türkçede sayıdan sonra isim tekil kalır. */
export function legacySeatOverflowOutcomeLine(overflow: LegacySeatOverflow): string {
  const keep = "Satın alma sırasında önce en eski hesap sahibi, sonra en eski kullanıcılar açık kalır."
  const users = overflow.deactivatedUsers > 0 ? `${overflow.deactivatedUsers} kullanıcı pasifleşir` : null
  const invites = overflow.revokedInvites > 0 ? `en yeni ${overflow.revokedInvites} bekleyen davet iptal edilir` : null
  if (users && invites) return `${keep} ${users}, ${invites}.`
  if (users) return `${keep} ${users}.`
  if (invites) return `${keep} ${invites[0].toLocaleUpperCase("tr-TR")}${invites.slice(1)}.`
  return keep
}

export const LEGACY_SEAT_OVERFLOW_ARRANGE_NOTE =
  "Kimin açık kalacağını satın almadan önce Üyeler sayfasından düzenleyebilirsiniz."

export const LEGACY_SEAT_OVERFLOW_LINK_LABEL = "Üyeler sayfasına git"
