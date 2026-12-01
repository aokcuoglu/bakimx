import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1292: kapalı-şube 403'ünü (`branch_closed`) tanıyan okuma rotalarını çağıran
 * istemci kodu çıplak `fetch(` değil `branchFetch(` kullanır; yoksa bayat oturumda
 * genel hata/boş durum görünür. Dosya düzeyinde taranır (bazı çağrı yerleri
 * `*_ENDPOINT` sabiti kullanır).
 *
 * Kör nokta: URL'si içe aktarılan bir sabitten gelen ya da fetch'i başka bir
 * yardımcının ardına saklayan dosya görünmez; `const f = fetch` gibi takma ad, yol
 * sözcüğü içermeyen `/api` rotaları ve `src/app/api` altı da kapsam dışıdır.
 */
const SRC = join(import.meta.dir, "..", "..")
const SCAN_DIRS = ["components", "hooks", "lib", "app"]

const COVERED = [
  "/api/customers",
  "/api/search/",
  "/api/vehicle-catalog/",
  "/api/vehicle-history",
  "/api/vehicles",
]
const ORDER_VERSION = /\/api\/orders\/\$\{[^}]*\}\/version/
const BARE_FETCH = /(?<![\w.])fetch\(|(?<![\w.])(?:window|globalThis|self)\.fetch\(/

/** Dosya (src'ye göreli) -> gerekçe (≥20 karakter). */
const ALLOWLIST: Record<string, string> = {}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (full === join(SRC, "app", "api")) continue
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

const files = SCAN_DIRS.flatMap((d) => walk(join(SRC, d)))
  .map((f) => ({ rel: f.slice(SRC.length + 1), text: readFileSync(f, "utf8") }))
  .filter((f) => f.rel !== "lib/branches/branch-closed-fetch.ts")

describe("branch-closed fetch kapısı (#1292)", () => {
  test("kapsanan yolları çağıran dosyalar çıplak fetch( kullanmaz", () => {
    const offenders = files
      .filter(
        (f) =>
          (COVERED.some((p) => f.text.includes(p)) || ORDER_VERSION.test(f.text)) &&
          BARE_FETCH.test(f.text) &&
          !(f.rel in ALLOWLIST),
      )
      .map((f) => f.rel)
    expect(offenders).toEqual([])
  })

  test("allowlist gerekçeli ve bayat değil", () => {
    for (const [rel, reason] of Object.entries(ALLOWLIST)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      const f = files.find((x) => x.rel === rel)
      expect(f).toBeDefined()
      expect(BARE_FETCH.test(f!.text)).toBe(true)
      expect(COVERED.some((p) => f!.text.includes(p)) || ORDER_VERSION.test(f!.text)).toBe(true)
    }
  })

  test("sağlık kontrolü: branchFetch( en az 10 dosyada", () => {
    expect(files.filter((f) => f.text.includes("branchFetch(")).length).toBeGreaterThanOrEqual(10)
  })
})
