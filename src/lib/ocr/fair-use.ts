import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { ocrFairUseWindow } from "@/lib/ocr/fair-use-shared"

export {
  OCR_FAIR_USE_EXCEEDED_CODE,
  OCR_FAIR_USE_WARNING_MILESTONES,
  decideOcrFairUse,
  ocrFairUseExceededMessage,
  ocrFairUseNotice,
  ocrFairUseWarningThreshold,
  ocrFairUseWindow,
  summarizeOcrFairUse,
  type OcrFairUseDecision,
  type OcrFairUseSummary,
} from "@/lib/ocr/fair-use-shared"

/**
 * Ruhsat OCR adil kullanım ölçümü (#1051) — sunucu tarafı sayım.
 *
 * Sayılan: hesabın tüm şubelerinde (`resolveBillingAccount(...).workshopIds`)
 * İstanbul takvim ayı içinde yazılmış `scanType = registration` ve
 * `cacheHit = false` OcrLog satırları — yani gerçekten sağlayıcıya giden ruhsat
 * okumaları. Byte-hash cache hit'leri sağlayıcıyı çağırmadığı için sayılmaz ve
 * sınır dolduktan sonra da servis edilmeye devam eder. `scanType` NULL olan
 * (geçiş öncesi, türü çıkarılamamış) satırlar da sayılmaz. Saf parçalar
 * (eşikler, karar, metinler) istemci güvenli `@/lib/ocr/fair-use-shared`'dadır.
 */

export type OcrFairUseClient = {
  ocrLog: { count(args: Prisma.OcrLogCountArgs): Promise<number> }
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
