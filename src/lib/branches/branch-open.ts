import type { Prisma } from "@prisma/client"

export const BRANCH_CLOSED_WRITE_MESSAGE = "Bu şube kapatılmış. Kayıt eklenemez veya değiştirilemez."

export class BranchClosedError extends Error {
  readonly code = "branch_closed"
  constructor(message: string = BRANCH_CLOSED_WRITE_MESSAGE) {
    super(message)
    this.name = "BranchClosedError"
  }
}

/** Oturum kapısı: yüklenmiş şube satırı kapalıysa fırlatır (#1192). */
export function assertBranchOpen(workshop: { closedAt: Date | null }): void {
  if (workshop.closedAt) throw new BranchClosedError()
}

/**
 * İşlem içi kapı (#1192): kapatma ile yarışan yazmaları engeller.
 *
 * `FOR KEY SHARE` bilinçli seçildi: sıradan UPDATE ile çakışmaz; çocuk FK
 * insert'inin aldığı kilidin aynısıdır; yalnız KENDİ şube satırını kilitler,
 * hesap satırını asla — #1127 hesap→şube kilit sırası bozulmaz. Aynı `Workshop`
 * satırındaki herhangi bir açık `FOR UPDATE`in (lockAccountThenBranchesTx; ekip,
 * faturalama, davet, ödeme, şube oluşturma kilitleri) arkasında bekler; hepsi
 * kısa ve yalnız DB işidir, yani yalnız-UPDATE yapan işlemler kısa bir bekleme
 * kazanır. READ COMMITTED'da eşzamanlı kapatma bitene kadar bekler, sonra
 * commit edilmiş `closedAt`'i yeniden okur.
 */
export async function assertBranchOpenTx(
  tx: Prisma.TransactionClient,
  workshopId: string,
): Promise<void> {
  const rows = await tx.$queryRaw<{ closedAt: Date | null }[]>`
    SELECT "closedAt" FROM "Workshop" WHERE id = ${workshopId} FOR KEY SHARE
  `
  const row = rows[0]
  if (!row || row.closedAt) throw new BranchClosedError()
}
