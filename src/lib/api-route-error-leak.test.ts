import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1223 — OCR / VIN / smart-capture route'ları beklenmeyen hatada ham `err.message`
 * döndürmemeli (iç mesaj sızar). Beklenmeyen hata `apiErrorResponse` ile genel
 * Türkçe mesaja çevrilir. Bu test catch bloğunda `message` değişkenini hataya
 * bağlayıp JSON'a koyan eski kalıbı kaynaktan yakalar.
 *
 * Bilinçli eşlemeler (VinLookupError → err.message, ocrProviderErrorResponse)
 * kapsam dışıdır: bunlar tipli, kullanıcıya anlamlı hatalardır.
 */
const ROUTES = [
  "parts/ocr",
  "plate/scan",
  "smart-capture/ocr",
  "smart-capture/confirm",
  "vin/scan",
  "vin/resolve",
]

describe("API route ham hata mesajı sızıntısı (#1223)", () => {
  for (const route of ROUTES) {
    test(`${route} ham hata mesajını istemciye dönmez ve apiErrorResponse kullanır`, () => {
      const src = readFileSync(join(import.meta.dir, "..", "app", "api", route, "route.ts"), "utf8")
      expect(src).not.toMatch(/const message = err instanceof Error \? err\.message/)
      expect(src).toMatch(/apiErrorResponse|gateErrorResponse/)
    })
  }
})
