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

const UNSCANNABLE_EXPORT =
  /^export\s*\{[^}]*\bas\s+(?:POST|PUT|PATCH|DELETE)\b[^}]*\}|^export\s+const\s*\{|^export\s*\*/m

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
      for (const method of METHODS) {
        const block = exportBlock(source, method)
        if (!block) continue
        if (ALLOWLIST.has(`${rel}::${method}`)) continue
        const gateAt = GATES.map((g) => block.indexOf(g)).filter((i) => i >= 0)
        if (gateAt.length > 0) {
          // Kapı hatası fırlatır; try dışında kalırsa istemci 500 alır.
          const tryAt = block.indexOf("try {")
          if (tryAt === -1 || Math.min(...gateAt) < tryAt) ungated.push(`${rel}::${method} (kapı try dışında)`)
          continue
        }
        if (delegatesToGatedAction(block, source)) continue
        ungated.push(`${rel}::${method}`)
      }
    }
    expect(ungated).toEqual([])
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
})
