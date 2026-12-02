import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1292 / #1294: bayat kapalı-şube oturumunda iş yeri API rotaları 403
 * `branch_closed` döner. İstemci kodu bu rotaları çıplak `fetch(` değil
 * `branchFetch(` (`@/lib/branches/branch-closed-fetch`) ile çağırır; yoksa
 * kurtarma yerine genel hata/boş durum görünür.
 *
 * Kural: taranan bir dosya çıplak `fetch(` içeriyorsa ya PREFIX_EXCLUDED bir
 * dizinin altındadır ya da ALLOWLIST'te gerekçesiyle durur. Dosya düzeyinde
 * taranır; URL'ye bakılmaz (`scan-client.ts` gibi uç noktayı parametreyle alan
 * yardımcılar da böylece yakalanır).
 *
 * Kapsam dışı (sunucu): `src/app/api/**`, her `route.ts`/`route.tsx` ve yardımcının
 * kendisi. Sunucuda (`window` yok) `branchFetch` düz `fetch`e geçer ve süreç
 * geneli kurtarma kilidine dokunmaz (#1294); yine de rotalarda anlamsız ve
 * yanıltıcı olduğu için sunucu rotaları `branchFetch(` İÇERMEMELİ (aşağıdaki test).
 *
 * Kör noktalar:
 * - Takma ad: `const f = fetch`, `fetchImpl: typeof fetch = fetch` → `fetchImpl(`
 *   eşleşmez (ör. `branch-switch-request.ts`, bilinçli olarak düz fetch).
 * - `XMLHttpRequest`, `navigator.sendBeacon`, `EventSource` görünmez.
 * - Yorum içindeki `fetch(` de eşleşir (yanlış pozitif): yorumda çağrı biçimi yazma.
 * - fetch'i taranan köklerin (`components`, `hooks`, `lib`, `app`) dışındaki bir
 *   modüle (ör. bir npm paketine) saklayan çağrı görünmez.
 */
const SRC = join(import.meta.dir, "..", "..")
const SCAN_DIRS = ["components", "hooks", "lib", "app"]
const HELPER = "lib/branches/branch-closed-fetch.ts"

const BARE_FETCH = /(?<![\w.])fetch\s*\(|(?<![\w.])(?:window|globalThis|self)\.fetch\s*\(/

/** Dizin öneki (src'ye göreli) -> gerekçe (≥20 karakter). */
const PREFIX_EXCLUDED: Record<string, string> = {
  "app/admin/":
    "platform personeli yüzeyi; rotalar requireAdminCapability ile kapılı, şubeye bağlı değil, branch_closed dönmez",
  "components/auth/":
    "oturumsuz giriş/kayıt/şifre akışları; kayıt sihirbazının /api/onboarding çağrısı tek tek branchFetch'e geçti",
  "components/marketing/": "açık pazarlama sayfaları; oturum yok, şube kapısına hiç girmez",
  "components/sections/": "açık site bölümleri (iletişim, demo OCR); oturumsuz uçları çağırır",
  "components/site-assistant/": "açık site asistanı ve canlı destek; oturumsuz ziyaretçi uçları",
}

/** Dosya (src'ye göreli) -> gerekçe (≥20 karakter). */
const ALLOWLIST: Record<string, string> = {
  "components/billing/purchase-wizard.tsx":
    "çıplak fetch yalnız isPublic iken /api/checkout'a gider; oturumsuz satın alma, şube kapısı yok",
  "components/catalog/vehicle-type-selector.tsx":
    "yalnız admin ürün formunda (app/admin/catalog/product-form.tsx); manageCatalog kapılı /api/admin/vehicle-catalog/* branch_closed dönmez, \"/\" kurtarması admin için yanlış olurdu (#1295)",
  "components/dashboard/dashboard-product-tour.tsx":
    "yalnız kimlik kapılı rota; keepalive POST dismiss içinde beklenir, bekletilen çağrı bayrağı hiç yazmazdı",
  "lib/sales/google-maps-client.ts":
    "satış danışmanı yüzeyi (getSalesAccess); iş yeri şubesine bağlı değil, branch_closed dönmez",
  "lib/admin-sso.ts": "sunucu tarafı dış OAuth çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/parts/getirbakim/http-getirbakim-provider.ts":
    "sunucu tarafı GetirBakım partner HTTP çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/calendar/google-calendar-provider.ts":
    "sunucu tarafı Google Calendar API çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/communications/providers/netgsm-provider.ts":
    "sunucu tarafı Netgsm SMS API çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/communications/providers/resend-provider.ts":
    "sunucu tarafı Resend e-posta API çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/ocr/openai-ocr-provider.ts":
    "sunucu tarafı OpenAI OCR çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/tami/client.ts": "sunucu tarafı TAMI ödeme API çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/tecdoc/rapidapi-provider.ts":
    "sunucu tarafı TecDoc RapidAPI çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
  "lib/vin/rapidapi-provider.ts":
    "sunucu tarafı VIN RapidAPI çağrısı; dış servis branch_closed dönmez, sunucuda branchFetch zaten düz geçiştir",
}

function isServerRoute(rel: string): boolean {
  return rel.startsWith("app/api/") || /(^|\/)route\.tsx?$/.test(rel)
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      walk(full, out)
    } else if (
      /\.tsx?$/.test(entry) &&
      !/\.test\.tsx?$/.test(entry) &&
      !/\.e2e\.ts$/.test(entry)
    ) {
      out.push(full)
    }
  }
  return out
}

const allFiles = SCAN_DIRS.flatMap((d) => walk(join(SRC, d))).map((f) => ({
  rel: f.slice(SRC.length + 1),
  text: readFileSync(f, "utf8"),
}))
const files = allFiles.filter((f) => f.rel !== HELPER && !isServerRoute(f.rel))
const serverRoutes = allFiles.filter((f) => isServerRoute(f.rel))

const isExcluded = (rel: string) => Object.keys(PREFIX_EXCLUDED).some((p) => rel.startsWith(p))

describe("branch-closed fetch kapısı (#1292, #1294)", () => {
  test("çıplak fetch( yalnız dışlanan dizinlerde ya da allowlist'te", () => {
    const offenders = files
      .filter((f) => BARE_FETCH.test(f.text) && !isExcluded(f.rel) && !(f.rel in ALLOWLIST))
      .map((f) => f.rel)
    expect(offenders).toEqual([])
  })

  test("allowlist gerekçeli ve bayat değil", () => {
    for (const [rel, reason] of Object.entries(ALLOWLIST)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      expect(existsSync(join(SRC, rel))).toBe(true)
      const f = files.find((x) => x.rel === rel)
      expect(f).toBeDefined()
      expect(BARE_FETCH.test(f!.text)).toBe(true)
    }
  })

  test("dışlanan dizinler gerekçeli ve bayat değil", () => {
    for (const [prefix, reason] of Object.entries(PREFIX_EXCLUDED)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      expect(files.some((f) => f.rel.startsWith(prefix) && BARE_FETCH.test(f.text))).toBe(true)
    }
  })

  test("sağlık kontrolü: tarama gerçekten dosya görüyor", () => {
    expect(files.length).toBeGreaterThanOrEqual(300)
    expect(files.filter((f) => f.text.includes("branchFetch(")).length).toBeGreaterThanOrEqual(55)
  })

  test("desen çıplak fetch'i yakalar, benzer adları yakalamaz", () => {
    for (const s of ["fetch(", "await fetch(", "fetch (", "fetch\n  (", "window.fetch(", "globalThis.fetch (", "self.fetch("]) {
      expect(BARE_FETCH.test(s)).toBe(true)
    }
    for (const s of ["branchFetch(", "prefetch(", "this.fetcher(", "fetchImpl(", "router.prefetch("]) {
      expect(BARE_FETCH.test(s)).toBe(false)
    }
  })

  test("sunucu rotaları branchFetch( kullanmaz", () => {
    expect(serverRoutes.length).toBeGreaterThan(0)
    expect(serverRoutes.filter((f) => f.text.includes("branchFetch(")).map((f) => f.rel)).toEqual([])
  })
})
