import { z } from "zod/v4"
import { ADDON_CANCELLATION_KEYS } from "@/lib/billing/addon-cancellation"
import { MAX_EXTRA_BRANCH_SLOTS } from "@/lib/billing/branch-slots"
import { ADDON_FEATURES, normalizeAddons, type AddonFeature } from "@/lib/plan"

/**
 * Admin'in atölye bazında açtığı ek özellikler (#827).
 *
 * Sunucu bu şemayla doğrular; bilinmeyen anahtar reddedilir. Tekrarlar ve sıra
 * yazımdan önce `normalizeAddons` ile tekilleştirilir, yani istemci aynı
 * anahtarı iki kez gönderse de veritabanına bir kez girer.
 */
export const workshopAddonsSchema = z
  .array(z.enum(ADDON_FEATURES, { error: "Geçersiz ek özellik." }))
  .max(ADDON_FEATURES.length * 2, "Çok fazla ek özellik gönderildi.")

/**
 * Admin'in elle verdiği aylık ek katalog kotası (`Workshop.extraVinQuota`).
 * Taban kotanın ÜZERİNE eklenir; 0 = ek kota yok.
 */
export const extraVinQuotaSchema = z
  .union([z.number(), z.string().trim().min(1, "Ek kota boş bırakılamaz.")], {
    error: "Ek kota sayı olmalıdır.",
  })
  .transform((value) => Number(value))
  .pipe(
    z
      .number({ error: "Ek kota sayı olmalıdır." })
      .int("Ek kota tam sayı olmalıdır.")
      .min(0, "Ek kota negatif olamaz.")
      .max(100_000, "Ek kota en fazla 100.000 olabilir."),
  )

/** Ek ruhsat okuma hakkının üst sınırı (#1113, ürün kararı 2026-11-30). */
export const MAX_OCR_EXTRA_SCANS = 10_000

/**
 * Admin'in verdiği ek ruhsat okuma hakkı (`Workshop.ocrExtraScans`, #1113).
 * Mutlak değerdir: bu ay için adil kullanım sınırının ÜZERİNE eklenir; 0 = ek hak yok.
 */
export const ocrExtraScansSchema = z
  .union([z.number(), z.string().trim().min(1, "Ek tarama hakkı boş bırakılamaz.")], {
    error: "Ek tarama hakkı sayı olmalıdır.",
  })
  .transform((value) => Number(value))
  .pipe(
    z
      .number({ error: "Ek tarama hakkı sayı olmalıdır." })
      .int("Ek tarama hakkı tam sayı olmalıdır.")
      .min(0, "Ek tarama hakkı negatif olamaz.")
      .max(MAX_OCR_EXTRA_SCANS, "Ek tarama hakkı en fazla 10.000 olabilir."),
  )

/**
 * Admin ek ruhsat okuma hakkı formu (#1113). Sayı kutusu boşaltılınca alan
 * `undefined` taşır (dize değil); boş gönderim "Bir sayı girin." der, sessizce
 * 0'a çevrilmez. Sunucu yine `ocrExtraScansSchema` ile doğrular.
 */
export const ocrExtraScansFormSchema = z.object({
  ocrExtraScans: z
    .number({ error: "Bir sayı girin." })
    .int("Ek tarama hakkı tam sayı olmalıdır.")
    .min(0, "Ek tarama hakkı negatif olamaz.")
    .max(MAX_OCR_EXTRA_SCANS, "Ek tarama hakkı en fazla 10.000 olabilir.")
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) {
        ctx.addIssue({ code: "custom", message: "Bir sayı girin." })
        return z.NEVER
      }
      return value
    }),
})

export type OcrExtraScansFormInput = z.input<typeof ocrExtraScansFormSchema>
export type OcrExtraScansFormValues = z.output<typeof ocrExtraScansFormSchema>

/** Admin'in elle verdiği ek koltuk sayısı (`Workshop.extraSeats`); 0–500 tam sayı. */
export const extraSeatsSchema = z
  .number({ error: "Geçersiz ek koltuk sayısı." })
  .int("Geçersiz ek koltuk sayısı.")
  .min(0, "Geçersiz ek koltuk sayısı.")
  .max(500, "Geçersiz ek koltuk sayısı.")

/** Admin'in verdiği ek şube hakkı (`Workshop.extraBranchSlots`); 0–20 tam sayı (#1050). */
export const branchSlotsSchema = z
  .number({ error: "Geçersiz şube hakkı." })
  .int("Geçersiz şube hakkı.")
  .min(0, "Geçersiz şube hakkı.")
  .max(MAX_EXTRA_BRANCH_SLOTS, "Geçersiz şube hakkı.")

/**
 * Admin'in kaldıracağı bekleyen dönem sonu iptalinin anahtarı (#1174). Hesapta
 * anahtar başına en fazla bir girdi olduğu için anahtar girdiyi tekil belirler.
 */
export const clearAddonCancellationSchema = z.enum(ADDON_CANCELLATION_KEYS, { error: "Geçersiz ek özellik." })

/** Admin formunun değerleri: anahtar başına aç/kapa + ek kota. */
export const workshopAddonsFormSchema = z.object({
  addons: z.object(
    Object.fromEntries(ADDON_FEATURES.map((addon) => [addon, z.boolean()])) as Record<
      AddonFeature,
      z.ZodBoolean
    >,
  ),
  extraVinQuota: extraVinQuotaSchema,
})

export type WorkshopAddonsFormValues = z.infer<typeof workshopAddonsFormSchema>

/** Form anahtar haritasını (`{ vinLookup: true, … }`) sıralı ek özellik listesine çevirir. */
export function addonsFromToggles(toggles: Partial<Record<AddonFeature, boolean>>): AddonFeature[] {
  return ADDON_FEATURES.filter((addon) => toggles[addon] === true)
}

/** Ek özellik listesini form anahtar haritasına çevirir (bilinmeyen dize yok sayılır). */
export function togglesFromAddons(addons: readonly string[]): Record<AddonFeature, boolean> {
  const enabled = normalizeAddons(addons)
  return Object.fromEntries(
    ADDON_FEATURES.map((addon) => [addon, enabled.includes(addon)]),
  ) as Record<AddonFeature, boolean>
}

export interface AddonsDiff {
  before: AddonFeature[]
  after: AddonFeature[]
  added: AddonFeature[]
  removed: AddonFeature[]
}

/** Denetim kaydı için önce/sonra farkı — iki taraf da normalize edilir. */
export function diffAddons(before: readonly string[], after: readonly string[]): AddonsDiff {
  const prev = normalizeAddons(before)
  const next = normalizeAddons(after)
  return {
    before: prev,
    after: next,
    added: next.filter((addon) => !prev.includes(addon)),
    removed: prev.filter((addon) => !next.includes(addon)),
  }
}
