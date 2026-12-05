import type { UserRole } from "@prisma/client"

/**
 * Deny-by-default rota kısıtlaması: usta/cirak/staff rolleri YALNIZ aşağıdaki
 * ön eklerden birine erişebilir. (app) altındaki diğer her rota bu roller için
 * /technician'a yönlenir. Yeni bir rota grubu eklendiğinde otomatik olarak
 * kısıtlı gelir — böylece beyaz liste yerine kara liste kullanılsaydı oluşacak
 * sızıntı riski ortadan kalkar.
 *
 * Test: src/lib/technician-route-access.test.ts bu listeyi (app)/ altındaki
 * gerçek dizinlerle karşılaştırır; yeni dizin eklenip liste güncellenmezse
 * kırmızıya düşer.
 */

export const TECHNICIAN_RESTRICTED_ROLES: readonly UserRole[] = ["usta", "cirak", "staff"]

export const TECHNICIAN_ALLOWED_PREFIXES: readonly string[] = [
  "/technician",
  "/account",
  // Technicians may open personal settings only, including the legacy URL.
  // Broader /settings/* stays deny-by-default via middleware prefix matching.
  "/settings/profile",
  "/settings/account",
  // Oluşturma merkezi (+) tüm rollere açık: yalnız "new" ekranları izinli,
  // liste/detay (/orders, /quotes…) deny-by-default kalmaya devam eder.
  "/orders/new",
  "/quotes/new",
  "/appointments/new",
  "/reminders/new",
]

/**
 * `/api` için deny-by-default beyaz liste (#1497). usta/cirak/staff yalnız bu ön eklere
 * erişir; ofis API'leri (ciro, alacak, ayarlar…) veritabanı rolüyle kapanır. Yeni bir
 * `src/app/api/*` dizini listelerden birine (ya da `technician-api-access.test.ts`
 * içindeki OFFICE_ONLY haritasına) yazılmadıkça test kırmızıya düşer.
 * `/api/customers` bilerek açık: kabul sihirbazı ve yeni teklif/randevu ekranları kullanır.
 */
export const TECHNICIAN_ALLOWED_API_PREFIXES: readonly string[] = [
  // Teknisyen ekranları
  "/api/technician",
  "/api/orders",
  "/api/intakes",
  "/api/photos",
  // Sihirbazlar
  "/api/customers",
  "/api/vehicles",
  "/api/search",
  "/api/vehicle-catalog",
  "/api/vehicle-history",
  "/api/smart-capture",
  "/api/plate",
  "/api/vin",
  // Parça
  "/api/parts",
  "/api/tecdoc",
  "/api/catalog",
  // Kabuk / kişisel
  "/api/account",
  "/api/branches/switch",
  // Kiracıya bağlı olmayan ya da kendi kapısı olan dizinler
  "/api/auth",
  "/api/version",
  "/api/live-chat",
  "/api/payments",
  "/api/health",
  "/api/demo-ocr",
  "/api/demo-request",
  "/api/support-request",
  "/api/cron",
  "/api/webhooks",
  "/api/admin",
]

export function isTechnicianRestrictedRole(role: string | undefined | null): boolean {
  if (!role) return false
  return (TECHNICIAN_RESTRICTED_ROLES as readonly string[]).includes(role)
}

export type SessionSurface = "tenant" | "sales"

export function getAppHomeRoute(
  role: string | undefined | null,
  surface?: SessionSurface,
): "/technician" | "/dashboard" | "/admin/sales" {
  if (surface === "sales") return "/admin/sales"
  return isTechnicianRestrictedRole(role) ? "/technician" : "/dashboard"
}

/** Sales cookies are deny-by-default outside the dedicated console surface. */
export function isRouteAllowedForSalesSurface(pathname: string): boolean {
  return pathname === "/admin/sales" || pathname.startsWith("/admin/sales/")
}

export function isRouteAllowedForTechnician(pathname: string): boolean {
  // Hub `/settings` redirects to `/settings/account` for personal settings.
  if (pathname === "/settings") return true
  return TECHNICIAN_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

export function isApiRouteAllowedForTechnician(pathname: string): boolean {
  return TECHNICIAN_ALLOWED_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}
