import { z } from "zod"
import { describe, expect, test } from "bun:test"
import { modelHintText } from "@/lib/catalog/model-search"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  shouldResetDependents,
  filterCatalogOption,
  filterTypeOption,
  modelStatusText,
  modelPlaceholder,
  typePlaceholder,
  modelsUrl,
  modelQueryForInputChange,
  modelLoadState,
  nextFocusAfterRemove,
  parseModelsResponse,
  modelEmptyText,
  readCatalogResponse,
  typeRowLabel,
} from "./vehicle-type-selector"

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

describe("vehicle-type-selector aranabilir seçici (#1306)", () => {
  const source = readFileSync(SELECTOR, "utf8")

  test("filterCatalogOption Türkçe I tuzağına dayanıklıdır", () => {
    expect(filterCatalogOption({ id: 1, name: "FIAT" }, "fia")).toBe(true)
    expect(filterCatalogOption({ id: 2, name: "AISIN" }, "ais")).toBe(true)
    expect(filterCatalogOption({ id: 3, name: "AISIN" }, "")).toBe(true)
    expect(filterCatalogOption({ id: 4, name: "FIAT" }, "opel")).toBe(false)
  })

  test("yer tutucular üç durumu ayırır", () => {
    expect(modelPlaceholder(false, false)).toBe("Önce marka seçin")
    expect(modelPlaceholder(true, true)).toBe("Modeller yükleniyor…")
    expect(modelPlaceholder(true, false)).toBe("Model ara veya seç")
    expect(typePlaceholder(false, false)).toBe("Önce model seçin")
    expect(typePlaceholder(true, true)).toBe("Araç tipleri yükleniyor…")
    expect(typePlaceholder(true, false)).toBe("Araç tipi ara veya seç")
  })

  test("Combobox kullanır, Select kullanmaz, Escape'i elle korumaz", () => {
    expect(source).toContain('@/components/ui/combobox"')
    expect(source).not.toContain("@/components/ui/select")
    expect(source).not.toContain("preventBaseUIHandler")
  })

  test("marka değişince model listesi aynı işleyicide sıfırlanır", () => {
    const start = source.indexOf("const handleBrandChange")
    const body = source.slice(start, source.indexOf("const handleModelChange"))
    expect(body).toContain("setModels([])")
  })

  test("ürün formu seçiciyi FormField'a bağlar", () => {
    const form = readFileSync(join(ROOT, "src/app/admin/catalog/product-form.tsx"), "utf8")
    expect(form).toContain('name="vehicleTypeIds"')
    // Tek izinli yazım: kapsam "Tüm araçlar"a dönünce temizleme (#1344).
    expect(form.match(/setValue\("vehicleTypeIds"/g)).toHaveLength(1)
    expect(form).toContain('setValue("vehicleTypeIds", []')
    expect(form).not.toContain("⚠️")
  })
})

describe("vehicle-type-selector aynı değer yeniden seçimi (#1306)", () => {
  const a = { id: 1, name: "FIAT" }

  test("aynı kimlik bağımlı alanları sıfırlamaz", () => {
    expect(shouldResetDependents(a, { id: 1, name: "FIAT" })).toBe(false)
    expect(shouldResetDependents(null, null)).toBe(false)
  })

  test("farklı kimlik ya da temizleme sıfırlar", () => {
    expect(shouldResetDependents(a, { id: 2, name: "OPEL" })).toBe(true)
    expect(shouldResetDependents(null, a)).toBe(true)
    expect(shouldResetDependents(a, null)).toBe(true)
  })

  test("işleyiciler yardımcıyla erken döner, 'Araç tipi ekle' düğmesi yoktur", () => {
    const source = readFileSync(SELECTOR, "utf8")
    expect(source.match(/if \(!shouldResetDependents\(/g)).toHaveLength(2)
    expect(source).not.toContain("Araç tipi ekle")
    expect(source).not.toContain("Badge")
  })
})

describe("sunucu taraflı model araması (#1308)", () => {
  test("modelsUrl q'yu kırpar, kodlar ve boşsa atlar", () => {
    expect(modelsUrl(5, "")).toBe("/api/admin/vehicle-catalog/models?brandId=5")
    expect(modelsUrl(5, " şk oda ")).toBe("/api/admin/vehicle-catalog/models?brandId=5&q=%C5%9Fk+oda")
    const url = new URL(modelsUrl(5, "a".repeat(200)), "http://x")
    expect(url.searchParams.get("q")).toHaveLength(80)
  })

  test("yalnız input-change sunucu sorgusu olur", () => {
    expect(modelQueryForInputChange("cor", "input-change")).toBe("cor")
    expect(modelQueryForInputChange("CORSA", "item-press")).toBe("")
    expect(modelQueryForInputChange("", "none")).toBe("")
  })

  test("modelLoadState dört durumu ayırır", () => {
    expect(modelLoadState(null, "", null)).toBe("idle")
    expect(modelLoadState(1, "", null)).toBe("loading")
    expect(modelLoadState(2, "", { brandId: 1, q: "" })).toBe("loading")
    expect(modelLoadState(1, " co ", { brandId: 1, q: "" })).toBe("searching")
    expect(modelLoadState(1, " co ", { brandId: 1, q: "co" })).toBe("ready")
  })

  test("marka süzgeci aksan ve Türkçe I duyarsız", () => {
    expect(filterCatalogOption({ id: 1, name: "ŞKODA" }, "sko")).toBe(true)
    expect(filterCatalogOption({ id: 2, name: "CITROËN" }, "citroen")).toBe(true)
  })

  test("kaynak: filter={null}, ortak debounce kancası ve route sunucuda arar", () => {
    expect(readFileSync(SELECTOR, "utf8")).toContain("filter={onSearchChange ? null : filter}")
    expect(readFileSync(SELECTOR, "utf8")).toContain("useDebouncedValue(")
    expect(readFileSync("src/hooks/use-debounced-value.ts", "utf8")).toContain("clearTimeout(")
    const route = readFileSync(ADMIN_ROUTES[1], "utf8")
    expect(route).toContain("parseAdminModelSearchQuery")
    expect(route).toContain("brandModelSearchArgs(")
    expect(route).not.toContain("limit: 200")
  })
})

describe("#1308 inceleme düzeltmeleri", () => {
  test("tip süzgeci ayraçları yok saymaz", () => {
    expect(filterTypeOption({ id: 1, name: "1.2 TCe (DZ16, DZ28)" }, "1.6")).toBe(false)
    expect(filterTypeOption({ id: 2, name: "1.6 16V" }, "1.6")).toBe(true)
  })

  test("durum metni ve ipucu", () => {
    expect(modelStatusText("searching", false, 0, null)).toBe("Aranıyor…")
    expect(modelStatusText("ready", false, 3, null)).toBe("3 model bulundu")
    expect(modelStatusText("ready", false, 200, "İpucu")).toBe("200 model bulundu. İpucu")
    expect(modelStatusText("ready", true, 0, null)).toBe("")
    expect(modelHintText(true, 0, 200)).toBeNull()
    expect(modelHintText(false, 5, 200)).toBeNull()
    expect(modelHintText(true, 5, 200)).toContain("İlk 200 model")
  })
})

describe("#1344 araç tipi seçici kusurları", () => {
  test("nextFocusAfterRemove: ortadaki sonrakine, sondaki öncekine, tek kalan null", () => {
    expect(nextFocusAfterRemove([1, 2, 3], 2)).toBe(3)
    expect(nextFocusAfterRemove([1, 2, 3], 3)).toBe(2)
    expect(nextFocusAfterRemove([1, 2, 3], 1)).toBe(2)
    expect(nextFocusAfterRemove([7], 7)).toBeNull()
    expect(nextFocusAfterRemove([1, 2], 9)).toBeNull()
  })

  test("parseModelsResponse JSON olmayan, hatalı ve şekilsiz yanıtta reddeder", async () => {
    await expect(parseModelsResponse(new Response("<html>", { status: 200 }))).rejects.toThrow()
    await expect(parseModelsResponse(new Response("<html>", { status: 502 }))).rejects.toThrow()
    await expect(parseModelsResponse(Response.json({}))).rejects.toThrow()
    await expect(parseModelsResponse(Response.json({ error: "x" }))).rejects.toThrow()
    await expect(parseModelsResponse(Response.json({ models: "x" }))).rejects.toThrow()
  })

  test("parseModelsResponse geçerli yanıtı çözer", async () => {
    const data = await parseModelsResponse(Response.json({ models: [], hasMore: true }))
    expect(data).toEqual({ models: [], hasMore: true })
    const noMore = await parseModelsResponse(Response.json({ models: [{ id: 1, name: "A" }] }))
    expect(noMore.hasMore).toBe(false)
  })

  test("typeRowLabel adı, yüklenirken 'Yükleniyor…', sonra kimlikli yedeği verir", () => {
    const types = [{ id: 5, name: "1.6 TDI" }]
    expect(typeRowLabel(5, { 5: "Ad" }, types, false)).toBe("Ad")
    expect(typeRowLabel(5, {}, types, false)).toBe("1.6 TDI")
    expect(typeRowLabel(9, {}, types, false)).toBe("Yükleniyor…")
    expect(typeRowLabel(9, {}, types, true)).toBe("Araç tipi #9")
  })

  test("tip alanı clearOnSelect ile verilir, model alanı vermez", () => {
    const source = readFileSync(SELECTOR, "utf8")
    expect(source.match(/^\s+clearOnSelect$/gm)).toHaveLength(1)
    expect(source).toContain("inputValue: text")
  })
})

describe("#1421 araç tipi seçici hata yolu", () => {
  test("modelEmptyText: hata varken açılır liste nötr kalır (tek canlı bölge satır içi uyarı)", () => {
    expect(modelEmptyText("ready", true)).toBe("")
    expect(modelEmptyText("ready", false)).toBe("Model bulunamadı")
    expect(modelEmptyText("loading", true)).toBe("Aranıyor…")
    expect(modelEmptyText("searching", false)).toBe("Aranıyor…")
  })

  test("readCatalogResponse: 200 HTML (oturum düştü) ortak geçersiz-yanıt yoluna düşer", async () => {
    const schema = z.object({ brands: z.array(z.object({ id: z.number(), name: z.string() })).optional() })
    const html = new Response("<html>login</html>", { status: 200, headers: { "content-type": "text/html" } })
    await expect(readCatalogResponse(html, schema, "/x")).rejects.toThrow("Sunucudan geçersiz yanıt")
    await expect(readCatalogResponse(new Response("x", { status: 500 }), schema, "/x")).rejects.toThrow("500")
    expect(await readCatalogResponse(Response.json({ brands: [{ id: 1, name: "A" }] }), schema, "/x")).toEqual({
      brands: [{ id: 1, name: "A" }],
    })
  })
})
