import { isPublicPage } from "@/lib/public-pages"
import {
  getAppHomeRoute,
  isRouteAllowedForTechnician,
  isTechnicianRestrictedRole,
  type SessionSurface,
} from "@/lib/technician-route-access"

/**
 * Middleware, istek yolunu sunucu bileşenlerine bu başlıkla iletir (#1490).
 * Middleware'in çalıştığı her istekte gelen değer sayfa isteklerinde üzerine yazılır, `/api`
 * isteklerinde silinir. `config.matcher` dışında kalan yollar middleware'den geçmez, ama o
 * yollarda sayfa ya da route handler yoktur.
 */
export const PATHNAME_HEADER = "x-bakimx-pathname"

/** `/api` istekleri için: istemcinin gönderdiği yol başlığını atar. */
export function requestHeadersWithoutPathname(incoming: Headers): Headers {
  const headers = new Headers(incoming)
  headers.delete(PATHNAME_HEADER)
  return headers
}

/** Gelen başlıkları kopyalar, yol başlığını middleware'in bildiği değerle ezer. */
export function forwardedRequestHeaders(incoming: Headers, pathname: string): Headers {
  const headers = new Headers(incoming)
  headers.set(PATHNAME_HEADER, pathname)
  return headers
}

/**
 * Çerezdeki `session.role` 7 gün bayat kalabilir; kapı veritabanı rolüyle burada
 * yeniden uygulanır. Yönlendirme hedefi döner, yönlendirme gerekmiyorsa null.
 *
 * - Yol başlığı yoksa karar verilmez (null): middleware her uygulama isteğinde
 *   başlığı yazar, yokluğu yalnız middleware'in çalışmadığı bir yol demektir ve
 *   burada yönlendirmek /technician'da döngü kurardı.
 * - Satış yüzeyi ve yönetici taklidi (impersonation) davranışı değişmez: ilki
 *   middleware'de ayrı kapıdan geçer, ikincisinde etkin rol hedef kullanıcınındır
 *   ve kurucu oturumunun rol kısıtı çerezdeki kendi rolüyle belirlenir.
 */
export function technicianGateRedirect(input: {
  dbRole: string | null | undefined
  surface?: SessionSurface
  impersonating?: boolean
  pathname: string | null | undefined
}): string | null {
  const { dbRole, surface, impersonating, pathname } = input
  if (!pathname) return null
  // Oturumsuz/herkese açık sayfalar (/login zorla çıkış dahil) ve platform konsolu
  // (/admin/* kendi `requireAdmin` kapısına sahip; SSO yöneticisi ve satış danışmanı
  // `staff` rolü taşıyabilir) bu kapının konusu değildir — döngü ve kilitlenme riski.
  if (isPublicPage(pathname) || pathname === "/admin" || pathname.startsWith("/admin/")) return null
  if (surface === "sales" || impersonating) return null
  if (!isTechnicianRestrictedRole(dbRole)) return null
  if (isRouteAllowedForTechnician(pathname)) return null
  return getAppHomeRoute(dbRole, surface)
}
