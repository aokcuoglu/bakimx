import { Prisma } from "@prisma/client"
import { InternalWorkshopAccessError, PasswordChangeRequiredError } from "@/lib/auth-errors"
import { SeatLimitError } from "@/lib/rbac"

/**
 * `code` yalnız arayüzün AYRI davranması gereken hatalar için doldurulur —
 * koltuk limiti düz bir hata satırı değil, paket yükseltme yönlendirmesi
 * göstermeli (BAK-37).
 */
export type ErrCode = "seat_limit"
export type Err = { ok: false; error: string; code?: ErrCode }

export function fail(error: string, code?: ErrCode): Err {
  return code ? { ok: false, error, code } : { ok: false, error }
}

/**
 * Hataları kullanıcının okuyabileceği cevaba çevirir.
 *
 * Prisma hatalarının mesajı BİLEREK dışarı verilmez: kullanıcıya "Unique
 * constraint failed on the fields: (`workshopId`, `username`)" göstermek hem
 * anlamsız hem de şema detayı sızdırır. Onlar `instanceof
 * Prisma.PrismaClientKnownRequestError` ile ayırt edilir ve sunucuya loglanır;
 * `code` alanı taşıması Prisma hatası olmanın kanıtı DEĞİLDİR (kapı hataları da
 * `code` taşır), bu yüzden yeni kodlu hata sınıfı için istisna eklemek gerekmez.
 */
export function toErr(e: unknown, fallback = "İşlem başarısız"): Err {
  if (e instanceof SeatLimitError) return fail(e.message, "seat_limit")
  if (e instanceof Error && !(e instanceof Prisma.PrismaClientKnownRequestError)) {
    return fail(e.message || fallback)
  }
  console.error("[team-actions] beklenmeyen hata:", e)
  return fail(fallback)
}
