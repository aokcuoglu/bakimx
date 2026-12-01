import { expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1225 / #1280 — kapı-sonucu KAPSAM testi.
 *
 * Server action'da fırlayan bir kapı hatası (`PlanWriteLockedError`,
 * `PermissionError`, `PasswordChangeRequiredError` …) istemcide toast yerine
 * genel hata ekranını açar. Sözleşme: kapı `resolveGate(() => requireWritable…)`
 * ile çağrılır ve hata `{ error, code, gate: true }` (ya da `{ ok: false, … }`)
 * SONUCU olarak döner; o action'ı çağıran API route'u sonucu
 * `isGateActionError` → `gateActionResultResponse` ile 403/409/429'a çevirir.
 *
 * İki iddia:
 *  1. `src/app/**\/*actions.ts` içinde (admin/ hariç) çıplak
 *     `await requireWritableWorkshop(` / `await requireWritableFeatureWorkshop(`
 *     kalmaz. Bilinçli istisna ALLOWLIST'e gerekçesiyle girer.
 *  2. `src/app/api/**\/route.ts` bir `@/app/…actions` modülünden `resolveGate(`
 *     kullanan bir action içe aktarıyorsa dosyada `gateActionResultResponse` geçer.
 *
 * Kör noktalar (bilerek kapsam dışı — burada yazılı ki "test yeşil" yanlış
 * güven vermesin):
 *  - Kapı önce bir değişkene atanıp sonra `await` edilirse ya da `.then(` ile
 *    zincirlenirse 1. iddia görmez (yalnız `await requireWritable…(` arar).
 *  - Kapı başka bir adla içe aktarılırsa (`import { requireWritableWorkshop as gate }`)
 *    görünmez.
 *  - `src/lib` altındaki yardımcıların kapı çağrıları (ör.
 *    `lib/external-procurement/service.ts`) taranmaz.
 *  - Adı `*actions.ts` ile bitmeyen `"use server"` dosyaları taranmaz.
 *  - Yalnız `export async function` gövdeleri ayrıştırılır. `export const x =
 *    async () =>` biçimindeki bir action kendi bloğu olarak görünmez: dosyadaki
 *    ilk `export async function`dan önceyse hiç taranmaz, sonraysa bir önceki
 *    fonksiyonun bloğuna karışır (çıplak kapısı yanlış ada yazılır ya da 2.
 *    iddiada `resolveGate(` hiç bulunmaz).
 *  - 2. iddia yalnız `@/app/…actions` alias'ıyla yapılan STATİK `import { … }`u
 *    eşler. Action'ı `await import(…)` ile ya da göreli yolla (`../actions`)
 *    yükleyen route görünmez.
 *  - 2. iddia dosya düzeyindedir: route'ta `gateActionResultResponse` bir kez
 *    geçiyorsa, aynı dosyadaki başka bir handler'ın kontrolü unutması yakalanmaz.
 *  - Hiçbir iddia istemci tarafının sonucu gösterdiğini (toast/Alert) denetlemez;
 *    o kısım davranış testleri (`gate-error-result.test.ts`) ve QA ile korunur.
 */

const APP_DIR = join(import.meta.dir, "..", "app")
const API_DIR = join(APP_DIR, "api")

/** Çıplak kapıyı bilerek koruyan action'lar. Anahtar: "dosya::fonksiyon". */
const ALLOWLIST = new Map<string, string>([
  [
    "(app)/orders/actions.ts::updateOrderStatusAction",
    "intakes/delivery-actions.ts bu action'ın fırlattığı PlanWriteLockedError'ı yakalayıp kilitli atölyede teslimi tamamlar (kilitli atölye teslim muafiyeti); sonuca çevrilirse muafiyet sessizce kırılır.",
  ],
])

const BARE_GATE = /await\s+requireWritable(?:Feature)?Workshop\(/

function walk(dir: string, match: (entry: string) => boolean, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, match, acc)
    else if (match(entry)) acc.push(full)
  }
  return acc
}

/** `export async function` gövdeleri, ada göre. rbac-coverage.test.ts ile aynı ayrıştırma. */
function actionBlocks(source: string): Map<string, string> {
  const blocks = new Map<string, string>()
  for (const block of source.split("\nexport async function ").slice(1)) {
    blocks.set(block.split("(")[0], block)
  }
  return blocks
}

test("server action'larda kapı resolveGate ile çağrılır (çıplak await kalmaz)", () => {
  const bare: string[] = []

  for (const file of walk(APP_DIR, (entry) => entry.endsWith("actions.ts"))) {
    const rel = file.slice(APP_DIR.length + 1)
    // /admin kendi ayrı yetki modeline sahip (platform yöneticisi, kiracı değil).
    if (rel.startsWith("admin/")) continue
    for (const [name, block] of actionBlocks(readFileSync(file, "utf8"))) {
      if (!BARE_GATE.test(block)) continue
      if (ALLOWLIST.has(`${rel}::${name}`)) continue
      bare.push(`${rel}::${name}`)
    }
  }

  expect(bare).toEqual([])
})

test("kapı sonucu döndüren action'ı çağıran API route'u sonucu gateActionResultResponse ile yanıtlar", () => {
  const missing: string[] = []
  const importRe = /import\s*\{([^}]*)\}\s*from\s*"@\/app\/([^"]*actions)"/g

  for (const file of walk(API_DIR, (entry) => entry === "route.ts")) {
    const source = readFileSync(file, "utf8")
    const gated: string[] = []

    for (const match of source.matchAll(importRe)) {
      const actionFile = join(APP_DIR, `${match[2]}.ts`)
      if (!existsSync(actionFile)) continue
      const blocks = actionBlocks(readFileSync(actionFile, "utf8"))
      for (const raw of match[1].split(",")) {
        const name = raw.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]
        if (blocks.get(name)?.includes("resolveGate(")) gated.push(name)
      }
    }

    if (gated.length > 0 && !source.includes("gateActionResultResponse")) {
      missing.push(`${file.slice(API_DIR.length + 1)} (${gated.join(", ")})`)
    }
  }

  expect(missing).toEqual([])
})

test("allowlist'teki her istisna hâlâ çıplak kapı kullanıyor ve gerekçesi yazılı", () => {
  for (const [key, reason] of ALLOWLIST) {
    expect(reason.length).toBeGreaterThan(20)
    const [rel, name] = key.split("::")
    const block = actionBlocks(readFileSync(join(APP_DIR, rel), "utf8")).get(name)
    expect(block).toBeDefined()
    expect(BARE_GATE.test(block ?? "")).toBe(true)
  }
})
