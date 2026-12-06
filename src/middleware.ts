import { NextResponse } from "next/server"
import { isKnownAppPath } from "@/lib/app-route-segments"
import { isPublicPage } from "@/lib/public-pages"
import { getSession, sessionOptions } from "@/lib/session"
import {
  AUTH_BOUNCE_COOKIE,
  AUTH_BOUNCE_TTL_SECONDS,
  isBounceLimitReached,
  LOGOUT_REASON_PARAM,
  nextBounceCount,
  SESSION_LOOP_REASON,
  shouldClearSessionOnLogin,
} from "@/lib/session-recovery"
import {
  getAppHomeRoute,
  isRouteAllowedForSalesSurface,
  isTechnicianRestrictedRole,
  isRouteAllowedForTechnician,
} from "@/lib/technician-route-access"
import { actionAwareRedirect, technicianRedirect } from "@/lib/technician-redirect"
import { apiRequestHeaders, forwardedRequestHeaders } from "@/lib/technician-route-gate"
import type { NextRequest } from "next/server"

// Two subdomains, one container (nginx preserves Host):
//   bakimx.com      = landing + auth + public token pages + /api
//   app.bakimx.com  = the authenticated app (clean URLs, no /app prefix)
const APP_ORIGIN = "https://app.bakimx.com"
const LANDING_ORIGIN = "https://bakimx.com"

// Landing host routing (#1158): a public page (`@/lib/public-pages`) is served
// here; a known app segment (`@/lib/app-route-segments`) is 301'd to the app
// host; anything else falls through to Next's not-found page with HTTP 404.

// API auth (host-agnostic — same container serves both hosts).
const PUBLIC_API_PREFIX = ["/api/auth", "/api/demo-request", "/api/support-request", "/api/cron"]
// Her `src/app/api/*` üst dizini ya burada ya da `src/middleware-api-prefixes.test.ts`
// içindeki EXCLUDED haritasında (gerekçesiyle) olmak zorunda (#1240).
const PROTECTED_API_PREFIX = [
  "/api/intakes", "/api/customers", "/api/vehicles", "/api/orders",
  "/api/workshop", "/api/photos", "/api/cashbox", "/api/parts",
  "/api/smart-capture", "/api/reminders", "/api/suppliers",
  "/api/technician", "/api/appointments", "/api/quotes", "/api/reports",
  "/api/billing", "/api/communications", "/api/calendar",
  "/api/catalog", "/api/vin", "/api/plate", "/api/account", "/api/branches",
  "/api/onboarding", "/api/search", "/api/settings", "/api/tecdoc",
  "/api/vehicle-catalog", "/api/vehicle-history",
]

/**
 * Zorla çıkış sinyali. (app)/layout.tsx, oturumu artık geçerli olmayan bir
 * kullanıcıyı `/login?expired=<lockReason>` (plan kilidi) veya
 * `/login?reason=session_invalid` (çerez geçerli ama karşılığı yok) ile buraya
 * yollar; oturum cookie'sini burada siliyoruz çünkü bir Server Component cookie
 * yazamaz. Middleware hem tam sayfa hem RSC (soft navigation) isteklerinde
 * çalıştığı için tek güvenilir nokta.
 *
 * Cookie temizlenmezse /login → (oturum görülür) → /dashboard → (layout reddeder)
 * → /login sonsuz döngüsü oluşur; bu yüzden sinyal varken oturumlu kullanıcıyı
 * /dashboard'a geri YOLLAMIYORUZ.
 */
function isForcedLogout(request: NextRequest): boolean {
  return shouldClearSessionOnLogin(request.nextUrl.searchParams)
}

function clearSession(response: NextResponse): NextResponse {
  response.cookies.set(sessionOptions.cookieName, "", {
    ...sessionOptions.cookieOptions,
    maxAge: 0,
  })
  response.cookies.set(AUTH_BOUNCE_COOKIE, "", { path: "/", maxAge: 0 })
  return response
}

/**
 * Son savunma hattı: /login ↔ /dashboard sekmelerini sayar.
 *
 * Yukarıdaki açık sinyal bilinen kök nedeni kapatır. Bu sayaç ise BİLİNMEYEN bir
 * neden (ileride eklenen bir kapı, beklenmedik bir veri durumu) yüzünden oluşan
 * döngüde kullanıcının kilitlenmesini engeller: limitte oturum imha edilir ve
 * giriş formu gösterilir. Sağlıklı kullanımda sayaç 1'i geçmez ve
 * AUTH_BOUNCE_TTL_SECONDS içinde kendiliğinden düşer.
 */
function guardBounce(request: NextRequest, redirectTo: string | URL): NextResponse {
  const raw = request.cookies.get(AUTH_BOUNCE_COOKIE)?.value

  if (isBounceLimitReached(raw)) {
    const loginUrl = new URL("/login", request.url)
    loginUrl.searchParams.set(LOGOUT_REASON_PARAM, SESSION_LOOP_REASON)
    return clearSession(NextResponse.redirect(loginUrl))
  }

  const response = NextResponse.redirect(redirectTo)
  response.cookies.set(AUTH_BOUNCE_COOKIE, String(nextBounceCount(raw)), {
    path: "/",
    maxAge: AUTH_BOUNCE_TTL_SECONDS,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  })
  return response
}

/** Sayfa gerçekten servis edildiyse döngü yok — sayacı temizle. */
function clearBounceIfPresent(request: NextRequest, response: NextResponse): NextResponse {
  if (request.cookies.has(AUTH_BOUNCE_COOKIE)) {
    response.cookies.set(AUTH_BOUNCE_COOKIE, "", { path: "/", maxAge: 0 })
  }
  return response
}

/**
 * İstek yolunu sunucu bileşenlerine iletir (#1490): `(app)/layout.tsx` çerezdeki
 * bayat rol yerine veritabanı rolüyle teknisyen kapısını uygular. Başlık her
 * seferinde üzerine yazılır — istemci kaynaklı değer asla geçmez.
 */
function nextWithPathname(request: NextRequest): NextResponse {
  return NextResponse.next({
    request: { headers: forwardedRequestHeaders(request.headers, request.nextUrl.pathname) },
  })
}

/**
 * `/api` istekleri: sayfa yol başlığı route handler'lara ulaşmaz; API yolu başlığı her
 * seferinde ezilir (#1497) — `requireIdentity` veritabanı rolüyle teknisyen kapısını uygular.
 * Rol kararı burada verilmez: çerezdeki rol 7 gün bayat kalabilir.
 */
function nextForApi(request: NextRequest): NextResponse {
  return NextResponse.next({
    request: { headers: apiRequestHeaders(request.headers, request.nextUrl.pathname) },
  })
}

function continueToApp(request: NextRequest): NextResponse {
  return clearBounceIfPresent(request, nextWithPathname(request))
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const host = (request.headers.get("host") || "").split(":")[0].toLowerCase()
  const isLocal =
    host === "" || host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")
  // The AWS-hosted dev env (app-dev.bakimx.com) serves the whole app on a single host (like
  // local dev) — no bakimx.com / app.bakimx.com split, so app routes don't bounce to prod.
  const isSingleHost = isLocal || host === "app-dev.bakimx.com"

  // ---- API: host-agnostic ----
  if (pathname.startsWith("/api/")) {
    if (PUBLIC_API_PREFIX.some((p) => pathname.startsWith(p))) return nextForApi(request)
    if (PROTECTED_API_PREFIX.some((p) => pathname.startsWith(p))) {
      const session = await getSession()
      if (!session?.userId) return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 })
      if (session.surface === "sales") {
        return NextResponse.json({ error: "Satış hesabı iş yeri API'lerine erişemez" }, { status: 403 })
      }
    }
    return nextForApi(request)
  }

  // ---- SINGLE-HOST (local dev + app-dev): path-based auth, clean URLs, no host split ----
  if (isSingleHost) {
    if (isPublicPage(pathname)) {
      if (pathname === "/") {
        const session = await getSession()
        if (session?.userId) {
          return NextResponse.redirect(new URL(getAppHomeRoute(session.role, session.surface), request.url))
        }
      }
      if (pathname === "/login") {
        const session = await getSession()
        if (session?.userId) {
          if (isForcedLogout(request)) return clearSession(nextWithPathname(request))
          const loginTarget = getAppHomeRoute(session.role, session.surface)
          return guardBounce(request, new URL(loginTarget, request.url))
        }
      }
      return clearBounceIfPresent(request, nextWithPathname(request))
    }
    const session = await getSession()
    if (!session?.userId) {
      const loginUrl = new URL("/login", request.url)
      loginUrl.searchParams.set("redirect", pathname)
      return actionAwareRedirect(request, loginUrl)
    }
    if (session.surface === "sales" && !isRouteAllowedForSalesSurface(pathname)) {
      return NextResponse.redirect(new URL("/admin/sales", request.url))
    }
    // BAK-106: usta/cirak/staff deny-by-default — izin listesi dışı /technician'a yönlenir.
    if (session.surface !== "sales" && isTechnicianRestrictedRole(session.role) && !isRouteAllowedForTechnician(pathname)) {
      return technicianRedirect(request, new URL("/technician", request.url).toString())
    }
    return continueToApp(request)
  }

  // ---- PROD: host-aware ----
  if (host === "www.bakimx.com") {
    return NextResponse.redirect(`${LANDING_ORIGIN}${pathname}${search}`, 301)
  }

  // Legacy /app/* → clean URLs on the app host (works from either host)
  if (pathname === "/app") return NextResponse.redirect(`${APP_ORIGIN}/dashboard`, 301)
  if (pathname.startsWith("/app/")) {
    return NextResponse.redirect(`${APP_ORIGIN}${pathname.slice(4)}${search}`, 301)
  }

  // ---- APP HOST (app.bakimx.com) ----
  if (host === "app.bakimx.com") {
    if (pathname === "/") {
      const session = await getSession()
      if (session?.userId) {
        const homeTarget = getAppHomeRoute(session.role, session.surface)
        return NextResponse.redirect(`${APP_ORIGIN}${homeTarget}`)
      }
      return NextResponse.redirect(`${APP_ORIGIN}/dashboard`)
    }
    // landing / auth / public-token pages belong on the landing host
    if (isPublicPage(pathname)) {
      return NextResponse.redirect(`${LANDING_ORIGIN}${pathname}${search}`)
    }
    // real app route → require auth (login lives on the landing host)
    const session = await getSession()
    if (!session?.userId) {
      const target = encodeURIComponent(`${APP_ORIGIN}${pathname}${search}`)
      return actionAwareRedirect(request, `${LANDING_ORIGIN}/login?redirect=${target}`, {
        externalOrigin: LANDING_ORIGIN,
      })
    }
    if (session.surface === "sales" && !isRouteAllowedForSalesSurface(pathname)) {
      return NextResponse.redirect(`${APP_ORIGIN}/admin/sales`)
    }
    // BAK-106: usta/cirak/staff deny-by-default
    if (session.surface !== "sales" && isTechnicianRestrictedRole(session.role) && !isRouteAllowedForTechnician(pathname)) {
      return technicianRedirect(request, `${APP_ORIGIN}/technician`)
    }
    return continueToApp(request)
  }

  // ---- LANDING HOST (bakimx.com) + unknown hosts ----
  if (isPublicPage(pathname)) {
    if (pathname === "/login") {
      const session = await getSession()
      if (session?.userId) {
        if (isForcedLogout(request)) return clearSession(nextWithPathname(request))
        const loginTarget = getAppHomeRoute(session.role, session.surface)
        return guardBounce(request, `${APP_ORIGIN}${loginTarget}`)
      }
    }
    return clearBounceIfPresent(request, nextWithPathname(request))
  }
  // app path requested on the landing host → move it to the app host
  if (isKnownAppPath(pathname)) {
    return NextResponse.redirect(`${APP_ORIGIN}${pathname}${search}`, 301)
  }
  // #1158: unknown path → Next renders not-found.tsx with HTTP 404 (no redirect
  // chain to /login, which Google reported as Soft 404 / redirected page).
  return nextWithPathname(request)
}

export const config = {
  // Statik public asset'leri (özellikle BrandLogo'nun 01..04-bakimx-* logo
  // variant'ları) middleware'den muaf tut. Aksi halde kök görsel istekleri
  // auth-gate edilip /login'e 307'lenir; bu yüzden app-dev/prod'da (next
  // start/standalone, dev'in aksine, middleware'i public static'lerde de
  // çalıştırır) logolar kayboluyordu — hem doğrudan erişimde hem next/image'in
  // kaynak fetch'inde. Ayrıca transactional e-postaların logosu (02-bakimx-
  // primary-dark.png) anonim çekildiği için kök PNG'ler de PUBLIC olmalı.
  // Kökteki tüm görsel dosyaları (svg/png/jpg/jpeg/webp/gif/ico), landing
  // marketing asset'leri (/landing/**) ve ortak illüstrasyonlar
  // (/illustrations/**) hariç bırakılır.
  //
  // /sw.js (BAK-129): service worker kökten servis edilmeli — auth kapısına
  // takılırsa /login'e 307'lenir, tarayıcı JavaScript yerine HTML alır ve
  // kayıt "unsupported MIME type" ile düşer. İçeriğinde kiracıya ait hiçbir
  // veri yok; payload'ı push mesajı taşır.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|landing/|illustrations/|models/|[^/]+\\.(?:svg|png|jpe?g|webp|gif|ico)$).*)"],
}
