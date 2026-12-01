import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1222 — API route kapı KAPSAM testi.
 *
 * `rbac-coverage.test.ts` yalnız `*actions.ts` dosyalarını tarar; route handler'ları
 * görmez. Bir route `getCurrentUserWithWorkshop()` ile yazarsa şifre-değiştirme
 * kapısını ve rol kapısını sessizce atlar. Bu test her `route.ts` içindeki
 * POST/PUT/PATCH/DELETE handler'ının ya kapıyı kendisinin çağırdığını ya da kapıyı
 * çağıran bir server action'a (`@/app/**` `actions` modülü) devrettiğini doğrular.
 *
 * #1242 — `GET` de taranır, ama yalnız YAZIYORSA: handler bloğunda (ya da devrettiği
 * `actions` fonksiyonunda) Prisma yazma çağrısı (`.create(`, `.update(`, `.upsert(`,
 * `.delete(`, `…Many(`, `$executeRaw`) varsa kapı ya da gerekçeli ALLOWLIST girdisi
 * istenir; salt-okunur GET'e dokunulmaz. Kör nokta: yazmayı `@/lib/**` yardımcısına
 * (`activateVerifiedWorkshop(…)`, `establishSession(…)` gibi) saklayan GET görünmez.
 *
 * Bilinen kör nokta: handler bloğu bir sonraki üst düzey `export`a kadar sürer
 * (parantez eşlemesi yok), yani handler'dan sonra gelen bir yardımcıdaki ya da
 * yorumdaki kapı çağrısı da sayılır. Re-export biçimleri (`export { x as POST }`,
 * yapı bozan `export const { … }`, `export *`) tarama göremeyeceği için yasaktır.
 *
 * Muafiyet gerekirse ALLOWLIST'e (route+metot) ya da PREFIX_ALLOWLIST'e (rota
 * ağacı) GEREKÇESİYLE eklenir.
 */

const SRC_DIR = join(import.meta.dir, "..")
const APP_DIR = join(SRC_DIR, "app")

const GATES = ["requireWritableWorkshop(", "requireWritableFeatureWorkshop(", "bakimxCatalogWriteGuard("]
const METHODS = ["POST", "PUT", "PATCH", "DELETE"]
/**
 * GET yalnız yazıyorsa kapıya tabidir (#1242). Yazma, bloğa değil TÜM route
 * dosyasına bakılarak aranır (handler üstündeki yardımcılar, `export const
 * dynamic` sonrası); yanlış pozitifin bedeli bir ALLOWLIST girdisidir. Prisma
 * olmayan `.delete(` / `.update(` de bilerek eşleşir: tarama fail-closed.
 */
const SCANNED_METHODS = [...METHODS, "GET"]
/** Prisma yazma çağrıları — `findMany` gibi okumalar eşleşmez. */
const WRITE_CALL =
  /\.(?:create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\s*\(|\$executeRaw(?:Unsafe)?\b/

/** Anahtar: "<src/app'e göreli route.ts yolu>::<METOT>". */
const ALLOWLIST = new Map<string, string>([
  [
    "api/intakes/[id]/delivery-otp/route.ts::POST",
    "Teslim akışı plan kilidi altında da tamamlanmalı (ürün kararı 2026-07-06); action assertCan + assertPasswordChanged uygular.",
  ],
  [
    "api/intakes/[id]/delivery-otp/verify/route.ts::POST",
    "Teslim akışı plan kilidi altında da tamamlanmalı (ürün kararı 2026-07-06); action assertCan + assertPasswordChanged uygular.",
  ],
  [
    "api/intakes/photos/route.ts::PUT",
    "replacePhotoAction hiçbir şey yazmaz (yalnız doğrulama/yanıt); yazma kapısı gerektirmez.",
  ],
  [
    "api/technician/push/route.ts::POST",
    "Kullanıcının kendi cihaz aboneliği; yalnız assertPasswordChanged (#1241) çağırır, plan kilidi/RBAC bilerek yok — plan kilidi altında da çalışmalı.",
  ],
  [
    "api/technician/push/route.ts::DELETE",
    "Kullanıcının kendi cihaz aboneliği; yalnız assertPasswordChanged (#1241) çağırır, plan kilidi/RBAC bilerek yok — plan kilidi altında da çalışmalı.",
  ],
  [
    "api/account/dashboard-tour/route.ts::POST",
    "Kullanıcının kendi kişisel bayrağı (pano turu); rol/plan kapısı anlamsız.",
  ],
  [
    "api/branches/switch/route.ts::POST",
    "Yalnız çağıranın kendi aktif-şube üyeliğini ve oturumunu yazar; plan kilidi altında da çalışmalı.",
  ],
  [
    "api/catalog/bakimx/match/route.ts::POST",
    "POST ile yapılan salt-okunur eşleştirme; yazma yapmaz, kendi okuma kapısı vardır.",
  ],
  [
    "api/intakes/photos/annotations/route.ts::GET",
    "Yanlış pozitif: GET salt-okunur; dosyadaki yazma çağrıları POST handler'ında (kendi kapı denetimiyle taranır). GET taraması tüm dosyaya baktığı için burada muaf.",
  ],
  [
    "api/branches/route.ts::GET",
    "Yanlış pozitif: GET salt-okunur; dosyadaki yazma çağrıları POST handler'ında (kendi kapı denetimiyle taranır). GET taraması tüm dosyaya baktığı için burada muaf.",
  ],
  [
    "api/technician/push/route.ts::GET",
    "Yanlış pozitif: GET salt-okunur; dosyadaki yazma çağrıları POST/DELETE handler'ında (kendi kapı denetimiyle taranır). GET taraması tüm dosyaya baktığı için burada muaf.",
  ],
])

/** Kendi kimlik/yetki modeline sahip rota ağaçları (kiracı oturumu değil). */
const PREFIX_ALLOWLIST = new Map<string, string>([
  ["api/admin/", "Platform yöneticisi kendi ayrı yetki modelini kullanır, kiracı kapısı uygulanamaz."],
  ["api/cron/", "Zamanlanmış iş; kiracı oturumu yok, gizli anahtar ile korunur."],
  ["api/auth/", "Oturum açmamış kullanıcı akışları (giriş, kayıt, şifre sıfırlama)."],
  ["api/webhooks/", "Dış sistem çağrısı; kiracı oturumu yok, imza/anahtar ile korunur."],
  ["api/payments/tami/", "Ödeme sağlayıcı akışı; plan bitmiş atölye de ödeme yapabilmeli."],
  ["api/checkout/", "Plan bitmiş atölyenin satın alma akışı; yazma kilidi uygulanamaz."],
  ["api/demo-ocr/", "Herkese açık demo; kiracı oturumu yok."],
  ["api/demo-request/", "Herkese açık demo talebi formu; kiracı oturumu yok."],
  ["api/support-request/", "Herkese açık destek formu; kiracı oturumu yok."],
  ["api/live-chat/", "Ziyaretçi canlı sohbeti; kiracı oturumu yok."],
])

function routeFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) routeFiles(full, acc)
    else if (entry === "route.ts") acc.push(full)
  }
  return acc
}

/** `export …` bildiriminden bir sonraki üst düzey `export`a kadar olan metin. */
function exportBlock(source: string, name: string): string | null {
  const re = new RegExp(
    `^export (?:async )?(?:function ${name}\\b|const ${name}\\b)`,
    "m"
  )
  const match = re.exec(source)
  if (!match) return null
  const rest = source.slice(match.index + 1)
  const next = rest.search(/\nexport /)
  return next === -1 ? rest : rest.slice(0, next)
}

function hasGate(text: string): boolean {
  return GATES.some((gate) => text.includes(gate))
}

/** `@/app/**` `actions` modüllerinden içe aktarılan { yerelAd -> { dosya, dışAd } }. */
function actionImports(source: string): Map<string, { file: string; exported: string }> {
  const out = new Map<string, { file: string; exported: string }>()
  const re = /import\s*\{([^}]*)\}\s*from\s*"@\/(app\/[^"]*actions)"/g
  for (const m of source.matchAll(re)) {
    const file = join(SRC_DIR, `${m[2]}.ts`)
    if (!existsSync(file)) continue
    for (const part of m[1].split(",")) {
      const spec = part.trim().replace(/^type\s+/, "")
      if (!spec) continue
      const [exported, local = exported] = spec.split(/\s+as\s+/)
      out.set(local.trim(), { file, exported: exported.trim() })
    }
  }
  return out
}

/** Bloğun çağırdığı her `actions` içe aktarması kapılıysa ve en az biri varsa true. */
function delegatesToGatedAction(block: string, source: string): boolean {
  let called = 0
  for (const [local, { file, exported }] of actionImports(source)) {
    if (!new RegExp(`\\b${local}\\(`).test(block)) continue
    called++
    const action = exportBlock(readFileSync(file, "utf8"), exported)
    if (!action || !hasGate(action)) return false
  }
  return called > 0
}

function writesData(text: string): boolean {
  return WRITE_CALL.test(text)
}

/** Bloğun çağırdığı `actions` fonksiyonlarından biri yazıyor mu? */
function delegatesToWritingAction(block: string, source: string): boolean {
  for (const [local, { file, exported }] of actionImports(source)) {
    if (!new RegExp(`\\b${local}\\(`).test(block)) continue
    const action = exportBlock(readFileSync(file, "utf8"), exported)
    if (action && writesData(action)) return true
  }
  return false
}

/** GET yalnız yazıyorsa taranır; diğer metotlar her zaman taranır. */
function needsGate(method: string, block: string, source: string): boolean {
  if (method !== "GET") return true
  return writesData(source) || delegatesToWritingAction(block, source)
}

/** Handler'ın kapı açığı: null = sorun yok, aksi halde nedeni. */
function gateGap(method: string, block: string, source: string): string | null {
  if (!needsGate(method, block, source)) return null
  const gateAt = GATES.map((g) => block.indexOf(g)).filter((i) => i >= 0)
  if (gateAt.length > 0) {
    // Kapı hatası fırlatır; try dışında kalırsa istemci 500 alır.
    const tryAt = block.indexOf("try {")
    return tryAt === -1 || Math.min(...gateAt) < tryAt ? "kapı try dışında" : null
  }
  return delegatesToGatedAction(block, source) ? null : "kapısız"
}

const UNSCANNABLE_EXPORT = new RegExp(
  [
    // `export { GET }`, `export { GET } from "./x"`, `export { x as POST }`
    "^export\\s*(?:type\\s*)?\\{[^}]*\\b(?:POST|PUT|PATCH|DELETE|GET)\\b[^}]*\\}",
    "^export\\s+(?:let|var)\\s+(?:POST|PUT|PATCH|DELETE|GET)\\b",
    "^export\\s+const\\s*\\{",
    "^export\\s*\\*",
  ].join("|"),
  "m"
)

function prefixReason(rel: string): string | undefined {
  for (const [prefix, reason] of PREFIX_ALLOWLIST) if (rel.startsWith(prefix)) return reason
  return undefined
}

describe("API route kapı kapsamı (#1222)", () => {
  const files = routeFiles(APP_DIR).map((file) => ({
    file,
    rel: file.slice(APP_DIR.length + 1),
  }))

  test("yazan her route handler'ı yazma kapısından geçer", () => {
    const ungated: string[] = []
    for (const { file, rel } of files) {
      if (prefixReason(rel)) continue
      const source = readFileSync(file, "utf8")
      for (const method of SCANNED_METHODS) {
        const block = exportBlock(source, method)
        if (!block) continue
        if (ALLOWLIST.has(`${rel}::${method}`)) continue
        const gap = gateGap(method, block, source)
        if (gap) ungated.push(`${rel}::${method} (${gap})`)
      }
    }
    expect(ungated).toEqual([])
  })

  test("örnek: yazan GET yakalanır, salt-okunur GET yakalanmaz", () => {
    const writingGet = `export async function GET() {\n  await prisma.thing.update({ where: { id } })\n}\n`
    const readingGet = `export async function GET() {\n  return prisma.thing.findMany()\n}\n`
    const gatedGet = `export async function GET() {\n  try {\n    await requireWritableWorkshop("x")\n    await prisma.thing.deleteMany({})\n  } catch {}\n}\n`
    const rawGet = `export async function GET() {\n  await prisma.$executeRaw\`UPDATE t SET a = 1\`\n}\n`
    expect(gateGap("GET", exportBlock(writingGet, "GET")!, writingGet)).toBe("kapısız")
    expect(gateGap("GET", exportBlock(rawGet, "GET")!, rawGet)).toBe("kapısız")
    expect(gateGap("GET", exportBlock(readingGet, "GET")!, readingGet)).toBeNull()
    expect(gateGap("GET", exportBlock(gatedGet, "GET")!, gatedGet)).toBeNull()
    // Salt-okunur olmayan metotlar yazma çağrısı olmasa da kapı ister.
    expect(gateGap("POST", "return 1", "")).toBe("kapısız")
  })

  test("örnek: yazma çağrısı deseni okumaları yakalamaz", () => {
    for (const call of ["x.create(", "x.createMany(", "x.update(", "x.updateMany(", "x.updateManyAndReturn(", "x.update (", "x.upsert(", "x.delete(", "x.deleteMany(", "p.$executeRaw`"]) {
      expect(writesData(call)).toBe(true)
    }
    // Prisma olmayan `.delete(` / `.update(` (Map, cache…) bilerek eşleşir: tarama fail-closed.
    for (const call of ["x.findMany(", "x.findFirst(", "x.count(", "x.aggregate(", "p.$queryRaw`", "updateTag("]) {
      expect(writesData(call)).toBe(false)
    }
  })

  test("örnek: yazan action'a devreden GET yakalanır", () => {
    const get = `import { createCustomerAction } from "@/app/(app)/customers/actions"\nexport async function GET() {\n  return createCustomerAction()\n}\n`
    expect(delegatesToWritingAction(exportBlock(get, "GET")!, get)).toBe(true)
    const read = `import { getIntakeAction } from "@/app/(app)/intakes/actions"\nexport async function GET() {\n  return getIntakeAction()\n}\n`
    expect(delegatesToWritingAction(exportBlock(read, "GET")!, read)).toBe(false)
  })

  test("örnek: taranamayan export biçimleri yakalanır", () => {
    for (const bad of [
      "export { GET }",
      'export { GET } from "./impl"',
      "export { x as POST }",
      "export { a, handler as DELETE, b }",
      "export let GET = h",
      "export var PUT = h",
      "export const { GET } = h",
      'export * from "./x"',
    ]) {
      expect(UNSCANNABLE_EXPORT.test(`${bad}\n`)).toBe(true)
    }
    for (const ok of ["export async function GET() {}", "export const GET = async () => {}", "export const dynamic = \"force-dynamic\"", "export { dynamic }"]) {
      expect(UNSCANNABLE_EXPORT.test(`${ok}\n`)).toBe(false)
    }
  })

  test("örnek: handler dışındaki yardımcıdaki yazma da GET'i kapıya bağlar", () => {
    const src = `async function touch() { await prisma.t.update({}) }\nexport const dynamic = "force-dynamic"\nexport async function GET() {\n  await touch()\n}\n`
    expect(gateGap("GET", exportBlock(src, "GET")!, src)).toBe("kapısız")
  })

  test("route'lar taramanın göremediği export biçimlerini kullanmaz", () => {
    const offenders = files
      .filter(({ file }) => UNSCANNABLE_EXPORT.test(readFileSync(file, "utf8")))
      .map(({ rel }) => rel)
    expect(offenders).toEqual([])
  })

  test("plan-guard'ın eski elle yazılmış kapısı hiçbir yerde kalmadı", () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) walk(full)
        else if (/\.tsx?$/.test(entry) && !entry.endsWith("api-route-gate-coverage.test.ts")) {
          if (readFileSync(full, "utf8").includes("assertWritableOr403")) offenders.push(full)
        }
      }
    }
    walk(SRC_DIR)
    expect(offenders).toEqual([])
  })

  test("allowlist'te bayat anahtar yok, her muafiyetin gerekçesi yazılı", () => {
    for (const [key, reason] of [...ALLOWLIST, ...PREFIX_ALLOWLIST]) {
      expect(reason.length).toBeGreaterThan(20)
      if (key.includes("::")) {
        const [rel, method] = key.split("::")
        const file = join(APP_DIR, rel)
        expect(existsSync(file)).toBe(true)
        expect(exportBlock(readFileSync(file, "utf8"), method)).not.toBeNull()
      } else {
        expect(files.some(({ rel }) => rel.startsWith(key))).toBe(true)
      }
    }
  })

  test("çıplak GET /api/settings rotası yok (ayar satırını süzmeden döndürüyordu, çağıranı yoktu)", () => {
    expect(existsSync(join(APP_DIR, "api/settings/route.ts"))).toBe(false)
  })
})

/**
 * #1282 — API route'larında çıplak oturum okuması.
 *
 * `requireAuth()` (ve onu kullanan `requireIdentity` / `getCurrentUser` /
 * `isAuthenticated`, ham `getSession`) bayat kapalı-şube oturumunu REDDETMEZ:
 * çerez kapatılmış şubeyi gösterirken çözümleme ev atölyesine düşer ve route
 * sessizce başka şubenin verisini döndürür (#1228 QA: bayat oturumda
 * `GET /api/search/customer-vehicle` ev atölyesinin müşterisini 200 ile verdi).
 * Şubeye özel okuma `requireBranchAuth()` (ya da `getCurrentUserWithWorkshop()` /
 * yazma kapıları) ile yapılır; bunlar 403 `branch_closed` fırlatır, bu yüzden
 * çağrı `try {` içinde durmalı ki `apiErrorResponse` onu 403'e çevirsin.
 *
 * Bu blok bilerek kendi başına durur: PREFIX_ALLOWLIST'i ATLAMAZ (`api/auth/`,
 * `api/payments/tami/` de taranır); muafiyet yalnız dosya+içe aktarım bazında,
 * gerekçesiyle BARE_AUTH_ALLOWLIST'e yazılır.
 *
 * Kör nokta: çıplak `requireAuth`'u saran yeni bir `@/lib/**` kapısı görünmez —
 * tarama yalnız route dosyasının kendi içe aktarımlarına bakar. Bugünkü sarmalayıcılar
 * (`tecdocRouteGuard`, `bakimxCatalogRouteGuard`, `getirbakimRouteGuard`,
 * `partLookupGuard`, `getAppData`) elle doğrulandı.
 * Ayrıca: içe aktarım yalnız tam `@/lib/auth` / `@/lib/session` belirteciyle eşleşir
 * (göreli yol, `require(…)`, `export { … } from` görünmez); `branchAuthOutsideTry`
 * çağrıdan önceki HERHANGİ bir `try {`i kabul eder, önceden kapanmış bir try/catch dahil.
 * Bugün hiçbir route bu biçimleri kullanmıyor.
 */

/** Modül → bayat kapalı-şube oturumunu reddetmeyen dışa aktarımlar. */
const BARE_SESSION_ENTRIES = new Map<string, ReadonlySet<string>>([
  ["@/lib/auth", new Set(["requireAuth", "requireIdentity", "getCurrentUser", "isAuthenticated"])],
  ["@/lib/session", new Set(["getSession"])],
])

/**
 * Kaynaktaki çıplak oturum içe aktarımları (dış adlarıyla; `x as y` → `x`).
 * `import type` ve tip-only belirteçler sayılmaz. Ad alanı (`import * as`) ve
 * dinamik `import("…")` tek tek ad göremediği için "*" döner.
 */
function bareSessionImports(source: string): string[] {
  const found = new Set<string>()
  const named = /import\s+(type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g
  for (const m of source.matchAll(named)) {
    if (m[1]) continue
    const entries = BARE_SESSION_ENTRIES.get(m[3])
    if (!entries) continue
    for (const part of m[2].split(",")) {
      const spec = part.trim()
      if (!spec || /^type\s/.test(spec)) continue
      const exported = spec.split(/\s+as\s+/)[0].trim()
      if (entries.has(exported)) found.add(exported)
    }
  }
  const namespace = /import\s+\*\s+as\s+[\w$]+\s+from\s*["']([^"']+)["']/g
  for (const m of source.matchAll(namespace)) if (BARE_SESSION_ENTRIES.has(m[1])) found.add("*")
  const dynamic = /\bimport\(\s*["']([^"']+)["']\s*\)/g
  for (const m of source.matchAll(dynamic)) if (BARE_SESSION_ENTRIES.has(m[1])) found.add("*")
  return [...found]
}

/** Anahtar: "<src/app'e göreli route.ts yolu>::<dış ad>". */
const BARE_AUTH_ALLOWLIST = new Map<string, string>([
  [
    "api/branches/switch/route.ts::requireAuth",
    "Toparlanma yolu: bayat kapalı-şube oturumu buradan açık şubeye geçer ya da çerezi eşitler; requireBranchAuth onu kilitlerdi.",
  ],
  [
    "api/branches/switch/route.ts::getSession",
    "Toparlanma yolu: bayat çerezin workshopId'sini etkin şubeyle eşitlemek için ham oturuma yazar; bayat oturumda çalışmak zorunda.",
  ],
  [
    "api/auth/resend-verification/route.ts::requireAuth",
    "Doğrulama öncesi kilit ekranı; yalnız kendi ev atölyesinin onay alanlarını okur, şube verisi döndürmez; catch her hatayı 401'e çevirir.",
  ],
  [
    "api/account/dashboard-tour/route.ts::getCurrentUser",
    "Yalnız kimlik: çağıranın kendi User satırındaki pano turu bayrağını yazar; şube verisi okumaz/döndürmez.",
  ],
  [
    "api/onboarding/route.ts::getCurrentUser",
    "Yalnız kimlik ön denetimi (401/403 iletisi); ardından requireWritableWorkshop gelir ve bayat oturumda branch_closed fırlatır.",
  ],
  [
    "api/payments/tami/initiate/route.ts::getCurrentUser",
    "Referansla çalışan herkese açık ödeme akışında isteğe bağlı oturum; yalnız tenant uyuşmazlığını reddetmek için okunur.",
  ],
  [
    "api/billing/orders/[id]/receipt/route.ts::getSession",
    "Hesap düzeyi fatura makbuzu; sahiplik DB'deki User.workshopId ile (ya da platform yöneticisi) doğrulanır, oturum şubesine dayanmaz.",
  ],
])

/** Handler bloğunda `requireBranchAuth(` `try {`ten önce mi (ya da try hiç yok mu)? */
function branchAuthOutsideTry(block: string): boolean {
  const callAt = block.indexOf("requireBranchAuth(")
  if (callAt === -1) return false
  const tryAt = block.indexOf("try {")
  return tryAt === -1 || callAt < tryAt
}

describe("API route'ları bayat kapalı-şube oturumunda ev atölyesine düşmez (#1282)", () => {
  const routes = routeFiles(APP_DIR).map((file) => ({
    file,
    rel: file.slice(APP_DIR.length + 1),
  }))

  test("hiçbir route allowlist dışında çıplak oturum okuması içe aktarmaz", () => {
    const offenders: string[] = []
    for (const { file, rel } of routes) {
      for (const entry of bareSessionImports(readFileSync(file, "utf8"))) {
        const key = `${rel}::${entry}`
        if (!BARE_AUTH_ALLOWLIST.has(key)) offenders.push(key)
      }
    }
    expect(offenders).toEqual([])
  })

  test("requireBranchAuth() çağrısı try içinde (branch_closed 500'e düşmez)", () => {
    const outside: string[] = []
    for (const { file, rel } of routes) {
      const source = readFileSync(file, "utf8")
      for (const method of SCANNED_METHODS) {
        const block = exportBlock(source, method)
        if (block && branchAuthOutsideTry(block)) outside.push(`${rel}::${method}`)
      }
    }
    expect(outside).toEqual([])
  })

  test("BARE_AUTH_ALLOWLIST'te bayat anahtar yok, her muafiyetin gerekçesi yazılı", () => {
    for (const [key, reason] of BARE_AUTH_ALLOWLIST) {
      expect(reason.length).toBeGreaterThan(20)
      const [rel, entry] = key.split("::")
      const file = join(APP_DIR, rel)
      expect(existsSync(file)).toBe(true)
      expect(bareSessionImports(readFileSync(file, "utf8"))).toContain(entry)
    }
  })

  test("örnek: çıplak içe aktarım biçimleri yakalanır, şube kapıları yakalanmaz", () => {
    expect(bareSessionImports(`import { requireAuth } from "@/lib/auth"\n`)).toEqual(["requireAuth"])
    expect(bareSessionImports(`import { requireAuth as auth } from "@/lib/auth"\n`)).toEqual(["requireAuth"])
    expect(
      bareSessionImports(`import {\n  getCurrentUserWithWorkshop,\n  requireIdentity,\n  isAuthenticated,\n} from '@/lib/auth'\n`).sort()
    ).toEqual(["isAuthenticated", "requireIdentity"])
    expect(bareSessionImports(`import { getSession } from "@/lib/session"\n`)).toEqual(["getSession"])
    expect(bareSessionImports(`import * as auth from "@/lib/auth"\n`)).toEqual(["*"])
    expect(bareSessionImports(`const { requireAuth } = await import("@/lib/auth")\n`)).toEqual(["*"])
    // Başka modülün aynı adlı dışa aktarımı (özellik kapısı) çıplak değildir.
    expect(bareSessionImports(`import { requireAuth } from "@/lib/cashbox/feature-auth"\n`)).toEqual([])
    expect(bareSessionImports(`import { requireBranchAuth, getCurrentUserWithWorkshop } from "@/lib/auth"\n`)).toEqual([])
    // Yalnız tip içe aktarımı çalışma zamanında oturum okumaz.
    expect(bareSessionImports(`import type { getCurrentUser } from "@/lib/auth"\n`)).toEqual([])
    expect(bareSessionImports(`import { type getCurrentUser, requireBranchAuth } from "@/lib/auth"\n`)).toEqual([])
    expect(bareSessionImports(`import { establishSession } from "@/lib/session"\n`)).toEqual([])

    expect(branchAuthOutsideTry(`GET() {\n  const u = await requireBranchAuth()\n  try {\n  } catch {}\n}`)).toBe(true)
    expect(branchAuthOutsideTry(`GET() {\n  const u = await requireBranchAuth()\n}`)).toBe(true)
    expect(branchAuthOutsideTry(`GET() {\n  try {\n    await requireBranchAuth()\n  } catch {}\n}`)).toBe(false)
    expect(branchAuthOutsideTry(`GET() {\n  try {\n  } catch {}\n}`)).toBe(false)
  })
})
