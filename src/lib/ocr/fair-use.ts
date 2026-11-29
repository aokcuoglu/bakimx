import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { usagePercent } from "@/lib/billing/usage"
import { formatNumber } from "@/lib/format"
import { formatTrLongDate } from "@/lib/format-date"
import { istanbulMonthStart } from "@/lib/istanbul-time"
import { ADDON_OCR_FAIR_USE_LIMIT } from "@/lib/plan"

/**
 * Ruhsat OCR adil kullanım ölçümü (#1051).
 *
 * Sayılan: hesabın tüm şubelerinde (`resolveBillingAccount(...).workshopIds`)
 * İstanbul takvim ayı içinde yazılmış `scanType = registration` ve
 * `cacheHit = false` OcrLog satırları — yani gerçekten sağlayıcıya giden ruhsat
 * okumaları. Byte-hash cache hit'leri sağlayıcıyı çağırmadığı için sayılmaz ve
 * sınır dolduktan sonra da servis edilmeye devam eder. `scanType` NULL olan
 * (geçiş öncesi, türü çıkarılamamış) satırlar da sayılmaz.
 */

export const OCR_FAIR_USE_EXCEEDED_CODE = "ocr_fair_use_exceeded"

/** Bir kez gösterilen uyarı eşikleri (kullanılan / sınır). */
export const OCR_FAIR_USE_WARNING_MILESTONES = [0.8, 0.9] as const

export type OcrFairUseClient = {
  ocrLog: { count(args: Prisma.OcrLogCountArgs): Promise<number> }
}

export type OcrFairUseSummary = {
  used: number
  limit: number
  remaining: number
  /** 0–100, `usagePercent` ile aynı yuvarlama. */
  pct: number
  exceeded: boolean
  /** Sayacın sıfırlandığı an: sonraki İstanbul ayının 1'i 00:00. */
  renewsAt: Date
}

/** Sayım penceresi: `now`'ın düştüğü İstanbul ayı. */
export function ocrFairUseWindow(now: Date = new Date()): { monthStart: Date; renewsAt: Date } {
  return { monthStart: istanbulMonthStart(now), renewsAt: istanbulMonthStart(now, 1) }
}

/**
 * Hakkı paylaşan atölyeler: hesabın müşteri şubeleri + oturum atölyesinin
 * kendisi (hesap listesinde yoksa bile kendi okumaları sayılır). Kimlikler
 * yalnız sunucuda, oturumdaki atölyeden çözülür.
 */
export function ocrFairUseScope(workshopId: string, accountWorkshopIds: readonly string[]): string[] {
  return [...new Set([workshopId, ...accountWorkshopIds])]
}

/** Bu ay hesap genelinde sağlayıcıya giden ruhsat okuması sayısı. */
export async function countOcrFairUseScans(
  workshopIds: readonly string[],
  db: OcrFairUseClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  if (workshopIds.length === 0) return 0
  const { monthStart, renewsAt } = ocrFairUseWindow(now)
  return db.ocrLog.count({
    where: {
      workshopId: { in: [...workshopIds] },
      scanType: "registration",
      cacheHit: false,
      createdAt: { gte: monthStart, lt: renewsAt },
    },
  })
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

/** Sınır dolduğunda 429 gövdesindeki nazik ret metni. */
export function ocrFairUseExceededMessage(
  limit: number = ADDON_OCR_FAIR_USE_LIMIT,
  renewsAt: Date = ocrFairUseWindow().renewsAt,
): string {
  return `Bu ayki ruhsat okuma adil kullanım sınırına (${formatNumber(limit)} tarama) ulaştınız. Bilgileri elle girerek devam edebilirsiniz; sınır ${formatTrLongDate(renewsAt)} tarihinde yenilenir. Daha fazlası için bizimle iletişime geçin.`
}
