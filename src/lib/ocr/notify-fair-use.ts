import { toast } from "sonner"

/** Eşik uyarısının ekranda kalma süresi: okunması gereken, tek seferlik bir bilgi. */
export const OCR_FAIR_USE_NOTICE_DURATION_MS = 10_000

/**
 * Ruhsat OCR adil kullanım eşik uyarısı (%80 / %90 / son hak, #1051). Sunucu
 * metni yalnız eşikte gönderir; üç ruhsat okuma yüzeyi de aynı biçimde gösterir.
 */
export function notifyOcrFairUse(notice: string | null | undefined): void {
  if (!notice) return
  toast.warning(notice, { duration: OCR_FAIR_USE_NOTICE_DURATION_MS })
}
