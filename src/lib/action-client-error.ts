/**
 * İstemci tarafı action hata yardımcıları (#1287). `action-gate-result.ts`
 * sunucu modüllerini içe aktarır ve istemci-güvenli değildir; istemci bileşenleri
 * kapı sonuçlarını yapısal olarak daraltır, burada yalnız saf yardımcılar durur.
 */

/** Beklenmeyen fırlatmada gösterilen sabit metin: Next üretimde `err.message`ı maskeler. */
export const GENERIC_ACTION_ERROR = "İşlem tamamlanamadı. Lütfen tekrar deneyin."

/** `redirect()` Next'te `NEXT_REDIRECT;…` digest'li bir hata fırlatır; gezinmeyi yönlendirici yapar. */
export function isNextRedirectError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false
  const digest = (err as { digest?: unknown }).digest
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;")
}

export type GateCta = { href: string; label: string }

/** Kapı koduna (ve plan kilidi nedenine) göre kullanıcıyı çözüme götüren bağlantı; CTA'sız kod için `null`. */
export function gateCtaFor(code: string | undefined, lockReason?: string | null): GateCta | null {
  switch (code) {
    case "plan_locked":
      // Onay bekleyen / reddedilen iş yeri için paket sayfası çözüm değildir.
      if (lockReason === "pending" || lockReason === "rejected") return null
      return { href: "/settings/plans", label: "Paketleri incele" }
    case "feature_locked":
      return { href: "/settings/plans", label: "Paketleri incele" }
    case "seat_limit":
      // Mesaj çıkışı kendisi söyler (tek kullanıcılı pakette yükseltme, fazlasında
      // "bizimle iletişime geçin" — `seatLimitMessage`); ekip sayfasındaki koltuk
      // uyarısı pakete göre doğru bağlantıyı taşır. "Paketleri incele" mesajla çelişirdi.
      return null
    case "password_change_required":
      return { href: "/settings/account", label: "Şifrenizi değiştirin" }
    default:
      return null
  }
}
