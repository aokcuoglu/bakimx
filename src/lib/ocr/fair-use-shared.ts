import { usagePercent } from "@/lib/billing/usage"
import { formatNumber } from "@/lib/format"
import { formatTrLongDate } from "@/lib/format-date"
import { istanbulMonthStart } from "@/lib/istanbul-time"
import { ADDON_OCR_FAIR_USE_LIMIT } from "@/lib/plan"

/**
 * Ruhsat OCR adil kullanımının (#1051) saf, istemci güvenli parçaları: eşikler,
 * pencere, özet, karar ve metinler. Veritabanı sayımı `@/lib/ocr/fair-use`
 * içindedir (Prisma'yı istemci paketine sokmamak için ayrı).
 */

export const OCR_FAIR_USE_EXCEEDED_CODE = "ocr_fair_use_exceeded"

/** Bir kez gösterilen uyarı eşikleri (kullanılan / sınır). */
export const OCR_FAIR_USE_WARNING_MILESTONES = [0.8, 0.9] as const

export type OcrFairUseSummary = {
  used: number
  limit: number
  remaining: number
  /** 0–100, `usagePercent` ile aynı yuvarlama — yalnız çubuk genişliği için. */
  pct: number
  exceeded: boolean
  /** Sınıra dahil admin ek hakkı (#1113): `limit - ADDON_OCR_FAIR_USE_LIMIT`, en az 0. */
  extra: number
  /** Sayacın sıfırlandığı an: sonraki İstanbul ayının 1'i 00:00. */
  renewsAt: Date
}

/** Hesap atölyesi satırındaki ek hak alanları (#1113). */
export type OcrExtraScansGrant = {
  ocrExtraScans: number
  ocrExtraScansMonth: Date | null
}

export type OcrFairUseDecision = {
  /** Sağlayıcı çağrılabilir mi (`usedBefore < limit`). */
  allowed: boolean
  /** Bu okuma eşiğe denk geliyorsa gösterilecek tek seferlik uyarı. */
  notice: string | null
}

/** Sayım penceresi: `now`'ın düştüğü İstanbul ayı. */
export function ocrFairUseWindow(now: Date = new Date()): { monthStart: Date; renewsAt: Date } {
  return { monthStart: istanbulMonthStart(now), renewsAt: istanbulMonthStart(now, 1) }
}

/**
 * Admin'in verdiği ek tarama hakkının (#1113) `now` anındaki geçerli miktarı.
 * Hak yalnız verildiği İstanbul ayında sayılır; ay dönünce (cron olmadan, okuma
 * anında) 0'a düşer. Ayı olmayan ya da negatif değer 0'dır.
 */
export function activeOcrExtraScans(grant: OcrExtraScansGrant, now: Date = new Date()): number {
  if (!grant.ocrExtraScansMonth) return 0
  if (grant.ocrExtraScansMonth.getTime() !== istanbulMonthStart(now).getTime()) return 0
  return Math.max(0, grant.ocrExtraScans)
}

/** Etkin aylık sınır: ticari sabit + bu ay geçerli ek hak (#1113). */
export function effectiveOcrFairUseLimit(grant: OcrExtraScansGrant, now: Date = new Date()): number {
  return ADDON_OCR_FAIR_USE_LIMIT + activeOcrExtraScans(grant, now)
}

/** Ek hak tanımlıysa bilgi notu (#1113); yoksa `null`. */
export function ocrFairUseExtraNote(extra: number): string | null {
  if (extra <= 0) return null
  return `Bu ay için ${formatNumber(extra)} ek tarama hakkı tanımlı.`
}

/**
 * Uyarı tonunun başladığı TAM sayım (ilk eşik, yukarı yuvarlanmış). Yüzde
 * yuvarlanır (799/1000 → %80); eşik kararı kesin sayıyla verilir.
 */
export function ocrFairUseWarningThreshold(limit: number): number {
  return Math.ceil(limit * OCR_FAIR_USE_WARNING_MILESTONES[0])
}

export function summarizeOcrFairUse(
  used: number,
  limit: number = ADDON_OCR_FAIR_USE_LIMIT,
  now: Date = new Date(),
): OcrFairUseSummary {
  const safeUsed = Math.max(0, used)
  return {
    used: safeUsed,
    limit,
    remaining: Math.max(0, limit - safeUsed),
    pct: usagePercent(safeUsed, limit),
    exceeded: safeUsed >= limit,
    extra: Math.max(0, limit - ADDON_OCR_FAIR_USE_LIMIT),
    renewsAt: ocrFairUseWindow(now).renewsAt,
  }
}

/**
 * Başarılı bir okumadan sonra gösterilecek tek seferlik uyarı. `usedAfter` bu
 * okuma dahil sayımdır; metin yalnız %80, %90 eşiğine tam basıldığında ve son
 * hak kullanıldığında döner, diğer okumalarda `null`.
 */
export function ocrFairUseNotice(
  usedAfter: number,
  limit: number = ADDON_OCR_FAIR_USE_LIMIT,
  workshopCount = 1,
  now: Date = new Date(),
): string | null {
  if (limit <= 0) return null
  if (usedAfter === limit) {
    const renewsAt = ocrFairUseWindow(now).renewsAt
    return `Bu ayki ruhsat okuma hakkınızın sonuncusunu kullandınız. Yeni okumalar ${formatTrLongDate(renewsAt)} tarihinde açılır; o zamana kadar bilgileri elle girebilirsiniz.`
  }
  const milestone = OCR_FAIR_USE_WARNING_MILESTONES.some((ratio) => usedAfter === Math.ceil(limit * ratio))
  if (!milestone) return null
  const shared = workshopCount > 1 ? " Hak hesap genelinde, tüm şubeler için ortaktır." : ""
  return `Ruhsat okuma: bu ay ${formatNumber(limit)} taramanın ${formatNumber(usedAfter)} tanesini kullandınız. Kalan ${formatNumber(limit - usedAfter)} tarama.${shared}`
}

/**
 * Sağlayıcı çağrısından önceki karar: `usedBefore` bu ay şimdiye kadarki
 * sayımdır. Sınıra ulaşılmışsa ret; değilse bu okuma (usedBefore + 1) bir
 * eşiğe denk geliyorsa uyarı metni.
 */
export function decideOcrFairUse(
  usedBefore: number,
  limit: number = ADDON_OCR_FAIR_USE_LIMIT,
  workshopCount = 1,
  now: Date = new Date(),
): OcrFairUseDecision {
  if (usedBefore >= limit) return { allowed: false, notice: null }
  return { allowed: true, notice: ocrFairUseNotice(usedBefore + 1, limit, workshopCount, now) }
}

/** Sınır dolduğunda 429 gövdesindeki nazik ret metni. */
export function ocrFairUseExceededMessage(
  limit: number = ADDON_OCR_FAIR_USE_LIMIT,
  renewsAt: Date = ocrFairUseWindow().renewsAt,
): string {
  return `Bu ay ruhsat okuma hakkınız doldu (${formatNumber(limit)} tarama). Bilgileri elle girerek devam edebilirsiniz; hak ${formatTrLongDate(renewsAt)} tarihinde yenilenir. Ek hak için bizimle iletişime geçin.`
}
