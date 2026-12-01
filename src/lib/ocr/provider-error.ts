import Anthropic from "@anthropic-ai/sdk"
import { NextResponse } from "next/server"
import { OcrUserError } from "./user-error"

export const OCR_PROVIDER_UNAVAILABLE_MESSAGE =
  "Okuma servisi şu an kullanılamıyor. Biraz sonra tekrar deneyin ya da bilgileri elle girin."

/**
 * Sağlayıcı tarafı arıza (kredi bitti, anahtar/izin, kota, aşırı yük, bağlantı):
 * kullanıcının düzeltebileceği bir şey değil. Kendi fırlattığımız Türkçe
 * `Error`'lar (okuma başarısız, HEIC/boyut) bu sınıfa girmez.
 */
export function isOcrProviderError(err: unknown): boolean {
  return err instanceof Anthropic.APIError && !(err instanceof Anthropic.APIUserAbortError)
}

/** Sağlayıcı arızasıysa 503 + Türkçe mesaj döner (ham sağlayıcı metni sızmaz), değilse null. */
export function ocrProviderErrorResponse(err: unknown, tag: string): NextResponse | null {
  if (!isOcrProviderError(err)) return null
  const apiErr = err as InstanceType<typeof Anthropic.APIError>
  const body = apiErr.error as { error?: { type?: string } } | undefined
  console.error(
    `[OCR PROVIDER UNAVAILABLE] route=${tag} status=${apiErr.status ?? "-"} type=${body?.error?.type ?? apiErr.name} request_id=${apiErr.requestID ?? "-"} message=${apiErr.message}`,
  )
  return NextResponse.json(
    { error: OCR_PROVIDER_UNAVAILABLE_MESSAGE, code: "ocr_provider_unavailable" },
    { status: 503 },
  )
}

/** Kullanıcıya yönelik OCR hatasıysa 4xx + kendi mesajı döner (loglanmaz), değilse null. */
export function ocrUserErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof OcrUserError)) return null
  return NextResponse.json({ error: err.message }, { status: err.status })
}
