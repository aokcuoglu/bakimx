import { normalizeAddons, type AddonFeature } from "../plan"
import { ADDON_CATALOG } from "../plans-catalog"

/**
 * Ek özellik "ücretli anahtar" kuralının TEK kaynağı (#1204). Yaprak modül:
 * `addon-pricing.ts` ve `addon-cancellation.ts` buradan alır, birbirini içe
 * aktarmaz (döngü kapısı: `addon-import-cycle.test.ts`). Yalnız tip içe
 * aktarımı yapar; istemci paketine `@prisma/client` çalışma zamanı girmez.
 */

/** Uygulama içinden sipariş verilebilen ek özellikler (#829). */
export const ADDON_ORDER_KEYS = ["vinLookup", "ocrIntake", "multiBranch"] as const
export type AddonOrderKey = (typeof ADDON_ORDER_KEYS)[number]

export function isAddonOrderKey(v: unknown): v is AddonOrderKey {
  return typeof v === "string" && (ADDON_ORDER_KEYS as readonly string[]).includes(v)
}

/** Anahtarların katalogdaki özellik birleşimi; katalogda olmayan anahtar boş katkı verir. */
export function addonKeyFeatures(keys: readonly string[]): AddonFeature[] {
  const set = new Set<AddonFeature>()
  for (const key of keys) {
    for (const f of ADDON_CATALOG.find((a) => a.key === key)?.features ?? []) set.add(f)
  }
  return [...set]
}

/** Anahtarın tüm özellikleri `have` kümesinde mi? */
export function hasAllAddonKeyFeatures(key: string, have: ReadonlySet<string>): boolean {
  return addonKeyFeatures([key]).every((f) => have.has(f))
}

/** Satın alınmış VE özellikleri hâlâ açık mı? Yenileme, iptal ve MRR aynı süzgeci kullanır. */
export function isEffectivelyPaidAddonKey(key: string, paidAddons: readonly string[], addons: readonly string[]): boolean {
  if (!paidAddons.includes(key)) return false
  return hasAllAddonKeyFeatures(key, new Set<string>(normalizeAddons(addons)))
}

/** Hesapta bugün ücretli olan sipariş anahtarları (iptal girdisinden bağımsız). */
export function paidAddonOrderKeys(paidAddons: readonly string[], addons: readonly string[]): AddonOrderKey[] {
  return paidAddons.filter(isAddonOrderKey).filter((key) => isEffectivelyPaidAddonKey(key, paidAddons, addons))
}
