import { NextResponse } from "next/server"
import { gateErrorResponse } from "@/lib/api-errors"

/**
 * Kapıdan fırlayan hatayı (`bakimxCatalogWriteGuard`) istemcinin
 * anlayacağı yanıta çevirir. Kapı hataları tek eşleme kaynağından
 * (`gateErrorResponse`, src/lib/api-errors.ts) gelir (bu kapı `SeatLimitError`
 * 409'unu ya da `WorkshopQuotaExceededError` 429'unu hiç fırlatmaz); tanınmayan hata 403'e
 * düşer — yazma ucunda "emin değilsen reddet" doğru varsayılan (paylaşılan
 * `apiErrorResponse`in jenerik 500'ü burada bilinçli olarak kullanılmaz).
 */
export function bakimxWriteGuardResponse(error: unknown): NextResponse {
  const gate = gateErrorResponse(error)
  if (gate) return gate
  const message =
    error instanceof Error && error.message
      ? error.message
      : "Bu işlem için yetkiniz yok."
  return NextResponse.json({ error: message }, { status: 403 })
}
