import { isAddonOrderKey, type AddonOrderKey } from "@/lib/billing/addon-pricing"
import type { GatedFeature } from "@/lib/plan"
import { ADDON_CATALOG } from "@/lib/plans-catalog"

/** Ayarlar → Paketler sayfasındaki ek özellikler bölümünün kimliği (başlık `id`'si). */
export const ADDON_SECTION_ID = "ayarlar-ek-ozellikler"

/** Ayarlar → Paketler sayfasındaki "Bekleyen ödeme" uyarısının kimliği (#1193). */
export const PENDING_PAYMENT_NOTICE_ID = "ayarlar-bekleyen-odeme"

/** Ayarlar → Paketler sayfasındaki Servis Paketi kartının kimliği. */
export const PLAN_SECTION_ID = "ayarlar-paket"

/** Kapının ait olduğu, uygulama içinden satın alınabilen ek özellik; yoksa `null` (#829). */
export function purchasableAddonKeyForFeature(feature: GatedFeature): AddonOrderKey | null {
  const item = ADDON_CATALOG.find((a) => a.purchasable && a.features.some((f) => f === feature))
  return item && isAddonOrderKey(item.key) ? item.key : null
}

/**
 * Ayarlar → Paketler'in ek özellikler bölümü, satın alma penceresi AÇILMADAN (#1175).
 * Bekleyen ek şube iptalinde kullanılır: oradaki "İptali geri al" hakkı korur;
 * satın alma penceresi ise sunucu tarafından reddedilirdi.
 */
export function addonSectionHref(): string {
  return `/settings/plans#${ADDON_SECTION_ID}`
}

/** Kilitli yüzeylerden satın alma penceresini açan bağlantı. */
export function addonPurchaseHref(key: AddonOrderKey): string {
  return `/settings/plans?addon=${key}#${ADDON_SECTION_ID}`
}

/** Ayarlar → Paketler'deki ek özellik satırının `id`'si (#1193); bekleyen iptal notları buraya atlar. */
export function addonRowId(key: AddonOrderKey): string {
  return `ayarlar-ek-ozellik-${key}`
}

/** Başka sayfalardan ek özellik satırına atlayan bağlantı (#1193). */
export function addonRowHref(key: AddonOrderKey): string {
  return `/settings/plans#${addonRowId(key)}`
}
