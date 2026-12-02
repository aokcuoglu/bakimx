import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1295 — admin ürün formundaki araç tipi seçicisi var olmayan
 * `/api/vehicle-catalog/types/names` yolunu çağırıyordu (404) ve atölye
 * route'ları iç personele 403 dönüyordu. Kaynak taraması: seçicinin çağırdığı
 * her yol gerçekten bir route dosyasına karşılık gelmeli ve admin kapısının
 * arkasında olmalı.
 */

const ROOT = join(import.meta.dir, "..", "..", "..")
const SELECTOR = join(ROOT, "src/components/catalog/vehicle-type-selector.tsx")
const ADMIN_PREFIX = "/api/admin/vehicle-catalog/"
const ADMIN_ROUTES = ["brands", "models", "types"].map((name) =>
  join(ROOT, "src/app/api/admin/vehicle-catalog", name, "route.ts"),
)

function selectorApiPaths(): string[] {
  const source = readFileSync(SELECTOR, "utf8")
  const paths = new Set<string>()
  for (const match of source.matchAll(/["'`](\/api\/[^"'`]*)["'`]/g)) {
    // Sorgu dizgesini ve şablon parçalarını at: yalnız yol kalır.
    paths.add(match[1].split(/[?$]/)[0].replace(/\/+$/, ""))
  }
  return [...paths]
}

describe("vehicle-type-selector API yolları (#1295)", () => {
  const paths = selectorApiPaths()

  test("seçici üç katalog yolunu çağırır", () => {
    expect(paths.sort()).toEqual(["brands", "models", "types"].map((n) => ADMIN_PREFIX + n))
  })

  test("her yol var olan bir route dosyasına karşılık gelir", () => {
    const missing = paths.filter((p) => !existsSync(join(ROOT, "src/app", p, "route.ts")))
    expect(missing).toEqual([])
  })

  test("her yol admin araç kataloğu yüzeyindedir", () => {
    expect(paths.filter((p) => !p.startsWith(ADMIN_PREFIX))).toEqual([])
  })

  test("seçici branchFetch kullanmaz (admin route branch_closed dönmez)", () => {
    expect(readFileSync(SELECTOR, "utf8")).not.toMatch(/from\s+["']@\/lib\/branches\/branch-closed-fetch["']/)
  })
})

describe("vehicle-type-selector yükleme davranışı (#1295)", () => {
  const source = readFileSync(SELECTOR, "utf8")

  test("hata toast'ı sabit kimlik taşır (paralel yüklemeler tek toast)", () => {
    expect(source).toContain('const CATALOG_LOAD_ERROR_TOAST_ID = "vehicle-catalog-load-error"')
    expect(source).toContain("{ id: CATALOG_LOAD_ERROR_TOAST_ID }")
    expect(source.match(/toast\.error\(/g)).toHaveLength(1)
  })

  test("istekler AbortSignal ile iptal edilebilir", () => {
    expect(source).toContain("fetch(url, { signal })")
    expect(source.match(/controller\.abort\(\)/g)?.length).toBeGreaterThanOrEqual(3)
  })

  test("rozet yedek adı Türkçe", () => {
    expect(source).not.toContain("`Type ${")
  })
})

describe("admin araç kataloğu route'ları (#1295)", () => {
  for (const file of ADMIN_ROUTES) {
    const label = file.slice(ROOT.length + 1)

    test(`${label} manageCatalog kapısıyla korunur`, () => {
      const source = readFileSync(file, "utf8")
      expect(source).toContain('requireAdminCapability("manageCatalog")')
    })

    test(`${label} kapıyı try dışında çağırır (404 500'e dönmesin)`, () => {
      const source = readFileSync(file, "utf8")
      const gate = source.indexOf('await requireAdminCapability("manageCatalog")')
      const tryAt = source.indexOf("try {")
      expect(gate).toBeGreaterThan(-1)
      expect(tryAt).toBeGreaterThan(gate)
    })

    test(`${label} atölye oturum kapısını içe aktarmaz`, () => {
      const source = readFileSync(file, "utf8")
      expect(source).not.toMatch(/from\s+["']@\/lib\/auth["']/)
    })
  }
})
