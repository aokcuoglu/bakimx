import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { effectiveOcrFairUseLimit, ocrFairUseWindow, type OcrExtraScansGrant } from "@/lib/ocr/fair-use-shared"
import { ADDON_OCR_FAIR_USE_LIMIT } from "@/lib/plan"

export {
  OCR_FAIR_USE_EXCEEDED_CODE,
  OCR_FAIR_USE_WARNING_MILESTONES,
  activeOcrExtraScans,
  decideOcrFairUse,
  effectiveOcrFairUseLimit,
  ocrFairUseExtraNote,
  ocrFairUseExceededMessage,
  ocrFairUseNotice,
  ocrFairUseWarningThreshold,
  ocrFairUseWindow,
  summarizeOcrFairUse,
  type OcrExtraScansGrant,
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

export type OcrFairUseLimitClient = {
  workshop: {
    findUnique(args: {
      where: { id: string }
      select: { ocrExtraScans: true; ocrExtraScansMonth: true }
    }): Promise<OcrExtraScansGrant | null>
  }
}

/**
 * Hesabın bu ayki etkin adil kullanım sınırı (#1113): ek hak hesap atölyesi
 * satırında tutulur. Oturum atölyesi hesabın kendisiyse sorgu atılmaz; şubede
 * hesap satırı okunur, bulunamazsa ticari sabit döner.
 */
export async function resolveOcrFairUseLimit(
  workshop: { id: string } & OcrExtraScansGrant,
  account: { accountWorkshopId: string; isAccountWorkshop: boolean },
  db: OcrFairUseLimitClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  if (account.isAccountWorkshop || account.accountWorkshopId === workshop.id) {
    return effectiveOcrFairUseLimit(workshop, now)
  }
  const accountRow = await db.workshop.findUnique({
    where: { id: account.accountWorkshopId },
    select: { ocrExtraScans: true, ocrExtraScansMonth: true },
  })
  return accountRow ? effectiveOcrFairUseLimit(accountRow, now) : ADDON_OCR_FAIR_USE_LIMIT
}
