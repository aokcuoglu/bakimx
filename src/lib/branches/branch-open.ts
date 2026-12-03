import type { Prisma } from "@prisma/client"

export const BRANCH_CLOSED_WRITE_MESSAGE = "Bu şube kapatılmış. Kayıt eklenemez veya değiştirilemez."

/** Bağlı olduğu şube kapatılmış kullanıcıya girişte/oturumda gösterilen ileti. */
export const BRANCH_CLOSED_MESSAGE =
  "Bağlı olduğunuz şube kapatılmış. Erişim için iş yeri sahibinizle görüşün."

/**
 * Bayat kapalı-şube oturumunda (çerez kapatılmış şubeyi gösteriyor) okuma/yazma
 * kapısının iletisi (#1282). Yazma kapısındaki "kayıt eklenemez" metni bir arama
 * ya da liste isteği için yanlış yönlendirir; çözüm sayfayı yenilemektir.
 */
export const BRANCH_CLOSED_SESSION_MESSAGE =
  "Çalıştığınız şube kapatıldı. Devam etmek için sayfayı yenileyin."

/** Kapalı şubeden sonra açık şubeye geçirilen kullanıcıya gösterilen bilgi (#1210). */
export const BRANCH_CLOSED_SWITCHED_NOTICE =
  "Çalıştığınız şube kapatıldı. Açık şubenize yönlendirildiniz."

/** Geçiş sürerken (hata sınırı ve ara ekran) gösterilen ileti (#1210). */
export const BRANCH_CLOSED_REDIRECT_MESSAGE =
  "Çalıştığınız şube kapatıldı. Açık şubenize yönlendiriliyorsunuz."

/** Geçiş sonrası hedef sayfaya taşınan tek seferlik bilgi bayrağı (`?notice=branch_closed`). */
export const BRANCH_CLOSED_NOTICE_PARAM = "notice"
export const BRANCH_CLOSED_NOTICE_VALUE = "branch_closed"

/**
 * Next, üretimde hata iletisini gizler ama özel `digest`'i korur; hata sınırı
 * (`(app)/error.tsx`) kapalı şube hatasını bu değerden tanır (#1210).
 */
export const BRANCH_CLOSED_DIGEST = "BRANCH_CLOSED"

/** API 403 gövdesindeki `code` değeri; istemci fetch tüketicileri bunu tanır (#1292). */
export const BRANCH_CLOSED_CODE = "branch_closed" as const

/**
 * Sunucu çağrısının hatası kapalı-şube reddi mi? Üretimde Next hata iletisini gizler
 * ama `digest`'i korur (#1210); `BranchClosedError` `resolveGate` tarafından çevrilmez,
 * yani action'dan fırlar (#1345). İstemci bileşenleri de kullanır (#1231).
 */
export function isBranchClosedDigestError(err: unknown): boolean {
  return err instanceof Error && (err as Error & { digest?: unknown }).digest === BRANCH_CLOSED_DIGEST
}

export class BranchClosedError extends Error {
  readonly code = BRANCH_CLOSED_CODE
  readonly digest = BRANCH_CLOSED_DIGEST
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
