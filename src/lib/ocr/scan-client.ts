import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"
import { UserFacingError } from "@/lib/user-error"

/** OCR sunucuda birkaç saniye sürebilir; istek süresiz asılı kalmasın. */
export const SCAN_TIMEOUT_MS = 45_000

export type ScanImagePayload = { dataUrl: string; mimeType: string }

/**
 * Kullanıcıya gösterilmeye hazır (Türkçe) mesaj taşıyan hata. `code`, sunucunun
 * makine-okur hata kodudur (ör. `ocr_fair_use_exceeded`, #1051); tarayıcı bu
 * koda göre birincil eylemi değiştirebilir.
 */
export class ScanError extends UserFacingError {
  readonly code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = "ScanError"
    this.code = code
  }
}

/**
 * Hata durumunda birincil eylem: kod çağıranın "el ile gir" kodlarından biriyse
 * ve el ile giriş yolu varsa tekrar çekmek anlamsızdır (ör. aylık hak doldu).
 */
export function scanErrorPrimaryAction(
  code: string | null | undefined,
  manualEntryErrorCodes: readonly string[] | undefined,
  hasManualEntry: boolean,
): "manual" | "retake" {
  if (!hasManualEntry || !code || !manualEntryErrorCodes) return "retake"
  return manualEntryErrorCodes.includes(code) ? "manual" : "retake"
}

/**
 * Tarayıcıdan yakalanan kareyi bir OCR uç noktasına gönderir ve JSON gövdesini döner.
 * Başarısızlıkta kullanıcıya gösterilebilir Türkçe mesajla `Error` fırlatır —
 * çağıran taraf yalnız başarı yolunu yazar.
 */
export async function postImageScan<T>(endpoint: string, payload: ScanImagePayload): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS)
  try {
    const res = await branchFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageDataUrl: payload.dataUrl, mimeType: payload.mimeType }),
      signal: controller.signal,
    })
    // Yanıt JSON olmayabilir (örn. proxy 502/504 HTML'i); güvenli çözümle.
    const raw = await res.text()
    let data: (T & { error?: string; code?: string }) | null = null
    try {
      data = raw ? (JSON.parse(raw) as T & { error?: string; code?: string }) : null
    } catch {
      data = null
    }
    if (!res.ok) {
      throw new ScanError(
        data?.error || "Sunucu beklenmedik bir yanıt döndü. Lütfen tekrar deneyin.",
        typeof data?.code === "string" ? data.code : undefined,
      )
    }
    if (!data) throw new ScanError("Sunucu beklenmedik bir yanıt döndü. Lütfen tekrar deneyin.")
    return data
  } catch (err) {
    if (err instanceof ScanError) throw err
    // AbortError dışındaki her şey (ağ kopması, DNS, CORS…) kullanıcı için aynı:
    // İngilizce tarayıcı mesajını sızdırmadan tek bir Türkçe mesaja indir.
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ScanError("Okuma zaman aşımına uğradı. Lütfen tekrar deneyin.")
    }
    throw new ScanError(branchFetchErrorMessage(err, "Bağlantı hatası. Lütfen tekrar deneyin."))
  } finally {
    clearTimeout(timeout)
  }
}
