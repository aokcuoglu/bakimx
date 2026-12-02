import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1223 — OCR / VIN / smart-capture route'ları beklenmeyen hatada ham hata
 * mesajı döndürmemeli (iç mesaj sızar). Son `catch` bloğu beklenmeyen hatayı
 * `apiErrorResponse(err)` ile genel Türkçe mesaja çevirmeli; `err.message`,
 * `error.message` ya da `String(err)` yalnız bilinçli, tipli bir dalda
 * (`instanceof OcrUserError` / `VinLookupError`) kullanılabilir. Kullanıcıya
 * yönelik OCR mesajları `OcrUserError` ile taşınır (`ocrUserErrorResponse`).
 *
 * Kör nokta: son `catch (` den dosya sonuna kadar taranır (parantez eşlemesi yok).
 */
const ROUTES = [
  { route: "parts/ocr", mapped: "ocrUserErrorResponse" },
  { route: "plate/scan", mapped: "ocrUserErrorResponse" },
  { route: "smart-capture/ocr", mapped: "ocrUserErrorResponse" },
  { route: "smart-capture/confirm", mapped: null },
  { route: "vin/scan", mapped: "ocrUserErrorResponse" },
  { route: "vin/resolve", mapped: "VinLookupError" },
]

/** Dal gövdesini ayıkla: `instanceof <typed>` ile başlayan `if (...) { ... }` / tek satır dalları. */
function stripTypedBranches(catchBody: string): string {
  return catchBody.replace(/if \(err instanceof (?:OcrUserError|VinLookupError)\) \{[^]*?\n    \}/g, "")
}

export function findLeaks(src: string): string[] {
  const idx = src.lastIndexOf("} catch (err)")
  if (idx < 0) return ["catch (err) bloğu bulunamadı"]
  const body = stripTypedBranches(src.slice(idx))
  const leaks: string[] = []
  if (!/apiErrorResponse\(err\)/.test(body) && !/gateErrorResponse\(err\)/.test(body)) {
    leaks.push("catch gövdesi apiErrorResponse(err) / gateErrorResponse(err) çağırmıyor")
  }
  // Loglama (console.*) satırları sızıntı değildir: yalnız JSON gövdesine giden kullanımlar aranır.
  const nonLog = body
    .split("\n")
    .filter((l) => !/console\.(error|warn|log)\(/.test(l))
    .join("\n")
  if (/\b(?:err|error)\.message\b|String\((?:err|error)\)/.test(nonLog)) {
    leaks.push("catch gövdesi tipli dal dışında err.message / String(err) kullanıyor")
  }
  return leaks
}

describe("API route ham hata mesajı sızıntısı (#1223)", () => {
  for (const { route, mapped } of ROUTES) {
    test(`${route}: son catch genel yanıt verir, ham mesaj sızdırmaz`, () => {
      const src = readFileSync(join(import.meta.dir, "..", "app", "api", route, "route.ts"), "utf8")
      expect(findLeaks(src)).toEqual([])
      if (mapped) expect(src).toContain(mapped)
    })
  }

  test("tarayıcı eski kalıbı yakalar (kendi kendini doğrulama)", () => {
    const old = `try {\n} catch (err) {\n    const message = err instanceof Error ? err.message : "x"\n    console.error("[X]", err)\n    return NextResponse.json({ error: message }, { status: 500 })\n  }\n}`
    expect(findLeaks(old).length).toBeGreaterThan(0)
    const imported = `import { apiErrorResponse } from "x"\ntry {\n} catch (err) {\n    return NextResponse.json({ error: err.message }, { status: 500 })\n  }`
    expect(findLeaks(imported).length).toBeGreaterThan(0)
  })
})
