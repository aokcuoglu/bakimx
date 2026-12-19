import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { APP_ROUTE_SEGMENTS, isKnownAppPath } from "./app-route-segments"
import { isPublicPage } from "./public-pages"

/**
 * #1158: ana sitede (bakimx.com) yalnız bilinen uygulama segmentleri
 * app.bakimx.com'a 301'lenir, geri kalan her yol 404 döner. Bu yüzden iki liste
 * dosya sistemiyle senkron kalmak ZORUNDA:
 *
 * - APP_ROUTE_SEGMENTS: `src/app/(app)` altında yeni bir rota dizini (ya da kökte
 *   yeni bir uygulama dizini) listeye yazılmazsa, ana sitedeki eski bağlantısı
 *   uygulamaya gitmek yerine 404 verir.
 * - Public sayfa listesi (`./public-pages`): `src/app/(site)` altındaki bir sayfa
 *   listede yoksa, tek host'lu dev'de çalışır ama prod ana sitede 404 verir.
 */

const APP_ROOT = path.resolve(__dirname, "../app")
const APP_GROUP_DIR = path.join(APP_ROOT, "(app)")
const SITE_GROUP_DIR = path.join(APP_ROOT, "(site)")

const ROUTE_FILES = new Set([
  "page.tsx",
  "page.ts",
  "page.jsx",
  "page.js",
  "page.mdx",
  "page.md",
  "route.ts",
  "route.tsx",
  "route.jsx",
  "route.js",
])

/**
 * Kökte bilinen route group'lar. Başka bir kök grup (`src/app/(ops)/foo`) ana
 * sitede `/foo` olarak middleware'in oturum/satış/usta kapılarına uğramadan
 * render edilirdi (#1158 sonrası listelenmemiş yollar next() alır) — bu yüzden
 * yeni bir kök grup sınıflandırılana kadar test kırmızı kalır.
 */
const KNOWN_ROOT_GROUPS = ["(app)", "(site)"]

/** `src/app/(app)` dizinleri, içinde hiç rota yok — eski /intakes rotaları silindi, yalnız action'lar kaldı. */
const APP_DIRS_WITHOUT_ROUTES = ["intakes"]

/** Kökteki (`src/app/*`) uygulama OLMAYAN dizinler — ana sitede public ya da host'tan bağımsız. */
const ROOT_NON_APP: Record<string, string> = {
  "admin-login": "platform personelinin oturumsuz Google SSO kapısı (BAK-94) — public",
  actions: "rota yok; paylaşılan server action modülleri",
  api: "API dalı middleware'de host'tan bağımsız ele alınır",
  fonts: "rota yok; next/font/local yazı tipi dosyaları (#1529)",
  design: "tasarım vitrin sayfası — public",
  invite: "davet bağlantısı oturumsuz açılır — public (/invite/)",
  "llms.txt": "LLM tarayıcıları için düz metin — public",
  p: "müşteriye paylaşılan teklif/rapor token sayfası — public (/p/)",
  payment: "TAMI 3DS dönüşü oturumsuz gelir — public (/payment)",
  s: "müşteriye paylaşılan servis özeti token sayfası — public (/s/)",
  "satin-al": "oturumsuz satın alma akışı — public (/satin-al)",
  w: "iş yeri özel giriş ekranı (BAK-38) — public (/w/)",
}

function isRouteGroup(name: string): boolean {
  return name.startsWith("(") && name.endsWith(")")
}

function listDirs(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
}

/**
 * Bir dizin altındaki her sayfa/route dosyası için örnek bir URL üretir.
 * Rota grupları URL'ye girmez, dinamik segmentler `sample` olur.
 */
function collectRouteUrls(dir: string, prefix: string): string[] {
  const urls: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && ROUTE_FILES.has(entry.name)) {
      urls.push(prefix === "" ? "/" : prefix)
    } else if (entry.isDirectory()) {
      const segment = isRouteGroup(entry.name)
        ? ""
        : entry.name.startsWith("[")
          ? "/sample"
          : `/${entry.name}`
      urls.push(...collectRouteUrls(path.join(dir, entry.name), `${prefix}${segment}`))
    }
  }
  return urls.sort()
}

function hasRoute(dir: string): boolean {
  return collectRouteUrls(dir, "").length > 0
}

/** `/orders/sample` → `orders`; `/` → `` */
function firstSegment(url: string): string {
  return url.split("/")[1] ?? ""
}

/** `(app)` altındaki URL'ler — iç içe route group'lar (`(app)/(ops)/x`) düzleştirilmiş olarak. */
function appGroupUrls(): string[] {
  return collectRouteUrls(APP_GROUP_DIR, "")
}

function appGroupFirstSegments(): Set<string> {
  return new Set(appGroupUrls().map(firstSegment))
}

describe("APP_ROUTE_SEGMENTS drift guard (#1158)", () => {
  test("every routed src/app/(app) URL segment is listed", () => {
    const missing = [...appGroupFirstSegments()]
      .filter((segment) => !APP_ROUTE_SEGMENTS.has(segment))
      .map((segment) => `/${segment}`)
      .sort()
    expect(
      missing,
      `Add these first URL segments of src/app/(app) routes to APP_ROUTE_SEGMENTS in src/lib/app-route-segments.ts — otherwise bakimx.com/<segment> returns 404 instead of moving to app.bakimx.com`,
    ).toEqual([])
  })

  test("APP_DIRS_WITHOUT_ROUTES really have no routes", () => {
    for (const name of APP_DIRS_WITHOUT_ROUTES) {
      const dir = path.join(APP_GROUP_DIR, name)
      expect(fs.existsSync(dir), `${name} no longer exists — drop it from APP_DIRS_WITHOUT_ROUTES`).toBe(true)
      expect(hasRoute(dir), `${name} now has a route — move it to APP_ROUTE_SEGMENTS`).toBe(false)
    }
  })

  test("every root-level src/app directory is classified as app or non-app", () => {
    const unclassified = listDirs(APP_ROOT).filter(
      (name) =>
        !KNOWN_ROOT_GROUPS.includes(name) && !APP_ROUTE_SEGMENTS.has(name) && !(name in ROOT_NON_APP),
    )
    expect(
      unclassified,
      `Classify these src/app directories: app surface → APP_ROUTE_SEGMENTS (src/lib/app-route-segments.ts); landing/public → src/lib/public-pages.ts + ROOT_NON_APP in this test. A new root route group is not allowed: move its routes under (app) or (site), otherwise they render on bakimx.com without the middleware auth/sales/technician checks`,
    ).toEqual([])
  })

  test("known root route groups exist", () => {
    for (const name of KNOWN_ROOT_GROUPS) {
      expect(fs.existsSync(path.join(APP_ROOT, name)), `${name} no longer exists — drop it from KNOWN_ROOT_GROUPS`).toBe(true)
    }
  })

  test("ROOT_NON_APP entries exist and are not app segments", () => {
    for (const name of Object.keys(ROOT_NON_APP)) {
      expect(fs.existsSync(path.join(APP_ROOT, name)), `${name} no longer exists — drop it from ROOT_NON_APP`).toBe(true)
      expect(APP_ROUTE_SEGMENTS.has(name)).toBe(false)
    }
  })

  test("every APP_ROUTE_SEGMENTS entry is a directory with a route", () => {
    const appSegments = appGroupFirstSegments()
    const stale = [...APP_ROUTE_SEGMENTS].filter((name) => {
      if (appSegments.has(name)) return false
      const rootDir = path.join(APP_ROOT, name)
      return !(fs.existsSync(rootDir) && hasRoute(rootDir))
    })
    expect(stale, "These APP_ROUTE_SEGMENTS entries have no routed directory — remove them").toEqual([])
  })

  test("every app route URL is a known app path and not a public page", () => {
    const urls = [
      ...appGroupUrls(),
      ...listDirs(APP_ROOT)
        .filter((name) => APP_ROUTE_SEGMENTS.has(name))
        .flatMap((name) => collectRouteUrls(path.join(APP_ROOT, name), `/${name}`)),
    ]
    expect(urls.length).toBeGreaterThan(0)
    expect(urls.filter((url) => !isKnownAppPath(url))).toEqual([])
    expect(urls.filter((url) => isPublicPage(url))).toEqual([])
  })
})

describe("landing pages stay public (#1158)", () => {
  test("every src/app/(site) route is a public page on the landing host", () => {
    const urls = collectRouteUrls(SITE_GROUP_DIR, "")
    expect(urls.length).toBeGreaterThan(0)
    expect(
      urls.filter((url) => !isPublicPage(url)),
      "Add these landing routes to PUBLIC_EXACT / PUBLIC_PREFIX in src/lib/public-pages.ts — otherwise they 404 on bakimx.com",
    ).toEqual([])
  })

  test("every routed root-level non-app directory (except api/actions) is public", () => {
    const urls = Object.keys(ROOT_NON_APP)
      .filter((name) => name !== "api" && name !== "actions")
      .flatMap((name) => collectRouteUrls(path.join(APP_ROOT, name), `/${name}`))
    expect(urls.length).toBeGreaterThan(0)
    expect(urls.filter((url) => !isPublicPage(url))).toEqual([])
  })

  test("no site route collides with an app segment", () => {
    const urls = collectRouteUrls(SITE_GROUP_DIR, "")
    expect(urls.filter((url) => isKnownAppPath(url))).toEqual([])
  })
})

describe("isKnownAppPath", () => {
  test.each([
    "/dashboard",
    "/orders/abc",
    "/settings/profile",
    "/admin",
    "/admin/sales",
    "/technician",
    "/bakimx-orders",
    "/onboarding/2",
    "/checkout",
    "/account",
  ])("%s is an app path", (pathname) => {
    expect(isKnownAppPath(pathname)).toBe(true)
  })

  test.each(["/pricing", "/features", "/xyz", "/intakes", "/admin-login", "/ordersxyz", "/", ""])(
    "%p is not an app path",
    (pathname) => {
      expect(isKnownAppPath(pathname)).toBe(false)
    },
  )
})
