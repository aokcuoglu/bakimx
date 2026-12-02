import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1303: `branchFetch` kurtarma kilidi yeniden kurulunca bekleyen çağrıyı
 * `BRANCH_CLOSED_SESSION_MESSAGE` ile reddeder (#1294). `try { …branchFetch(…) }
 * catch { toast.error("sabit metin") }` bu reddi yutar; kullanıcı kurtarma
 * metnini hiç görmez. Catch gövdesi metni `branchFetchErrorMessage(err, "yedek")`
 * ile kurmalı, `isBranchClosedSessionError(err)` ile ayırmalı ya da yakalanan
 * hatanın `.message`ini kullanmalı (`e.message`); bağlamayı yalnız `console.error`a vermek yetmez.
 *
 * Kural: taranan dosyada `branchFetch(` içeren bir try'ın catch'i, yorumsuz
 * gövdesinde dize/şablon sabiti taşıyor ve yukarıdakilerin hiçbirini yapmıyorsa
 * ihlaldir. Sabit içermeyen (sessiz) gövde serbesttir: arama/yoklama/seçenek yükleyiciler.
 *
 * Kör noktalar:
 * - Dize/regex/şablon içindeki süslü parantez kaba eşleşmeyi şaşırtabilir.
 * - `.catch(() => …)` zincirleri ve `branchFetch`i saran yardımcılar görünmez (#1322).
 * - Sabit metin bir const/değişkense (`GENERIC_REQUEST_ERROR`) sabit sayılmaz.
 * - Mesajın gerçekten ekrana basıldığını kanıtlamaz.
 */
const SRC = join(import.meta.dir, "..", "..")
const SCAN_DIRS = ["components", "hooks", "lib", "app"]
const HELPER = "lib/branches/branch-closed-fetch.ts"

/** Dizin öneki (src'ye göreli) -> gerekçe (≥20 karakter). */
const PREFIX_EXCLUDED: Record<string, string> = {
  "components/auth/": "oturumsuz giriş/kayıt akışları; kapalı şube oturumu yoktur",
}

/** Dosya (src'ye göreli) -> gerekçe (≥20 karakter). */
const ALLOWLIST: Record<string, { reason: string; count: number }> = {
  "lib/parts/bakimx-client.ts": {
    reason:
      "arama/eşleştirme catch'leri { status: \"error\" } durum nesnesi döner, metin çağıranın bileşeninde çizilir; sarmalayıcı yardımcı takibi #1322",
    count: 2,
  },
  "lib/parts/getirbakim/client.ts": {
    reason:
      "catch { status: \"unavailable\" } durum nesnesi döner, metin çağıranda çizilir; sarmalayıcı yardımcı takibi #1322",
    count: 1,
  },
  "components/billing/resend-verify-button.tsx": {
    reason:
      "catch yalnız setState(\"error\") durum değeri yazar; sabit metin render'da, kilit ekranı kapalı şube oturumu değil; takip #1322",
    count: 1,
  },
  "components/technician/technician-push-toggle.tsx": {
    reason:
      "algılama catch'i sessizce setState(\"not-configured\") yazar (metin yok); metin gösteren catch'ler göç etti",
    count: 1,
  },
}

/** Henüz göç etmemiş dosya -> gerekçe. Boş kalmalı. */
const PENDING_MIGRATION: Record<string, { reason: string; count: number }> = {}

function isServerRoute(rel: string): boolean {
  return rel.startsWith("app/api/") || /(^|\/)route\.tsx?$/.test(rel)
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      walk(full, out)
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) && !/\.e2e\.ts$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1")
}

const CATCH_RE = /\}\s*catch\s*(?:\(\s*([A-Za-z_$][\w$]*)\s*(?::\s*\w+\s*)?\)\s*)?\{/g
const LITERAL_RE = /"(?:[^"\\\n]|\\.)+"|'(?:[^'\\\n]|\\.)+'|`[^`]+`/

function matchBackward(text: string, closeIdx: number): number {
  let depth = 0
  for (let i = closeIdx; i >= 0; i--) {
    if (text[i] === "}") depth++
    else if (text[i] === "{" && --depth === 0) return i
  }
  return -1
}

function matchForward(text: string, openIdx: number): number {
  let depth = 0
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === "{") depth++
    else if (text[i] === "}" && --depth === 0) return i
  }
  return -1
}

/** İhlal eden catch'lerin 1 tabanlı satır numaraları. */
export function findCatchOffenders(text: string): number[] {
  const lines: number[] = []
  for (const m of text.matchAll(CATCH_RE)) {
    const closeBraceIdx = m.index!
    const openBraceIdx = m.index! + m[0].length - 1
    const tryOpen = matchBackward(text, closeBraceIdx)
    const catchEnd = matchForward(text, openBraceIdx)
    if (tryOpen < 0 || catchEnd < 0) continue
    const tryText = text.slice(tryOpen, closeBraceIdx)
    if (!tryText.includes("branchFetch(")) continue
    const body = stripComments(text.slice(openBraceIdx + 1, catchEnd))
    if (!LITERAL_RE.test(body)) continue
    if (body.includes("branchFetchErrorMessage(") || body.includes("isBranchClosedSessionError(")) continue
    const binding = m[1]
    if (binding && new RegExp(`(?<![\\w$.])${binding.replace(/\$/g, "\\$")}\\.message(?![\\w$])`).test(body)) continue
    lines.push(text.slice(0, closeBraceIdx).split("\n").length)
  }
  return lines
}

const allFiles = SCAN_DIRS.flatMap((d) => walk(join(SRC, d))).map((f) => ({
  rel: f.slice(SRC.length + 1),
  text: readFileSync(f, "utf8"),
}))
const files = allFiles.filter(
  (f) => f.rel !== HELPER && !isServerRoute(f.rel) && f.text.includes("branchFetch("),
)
const isExcluded = (rel: string) => Object.keys(PREFIX_EXCLUDED).some((p) => rel.startsWith(p))

describe("branch-closed catch kapısı (#1303)", () => {
  test("branchFetch'li try'ın catch'i kurtarma metnini yutmaz", () => {
    const offenders = files
      .filter((f) => !isExcluded(f.rel) && !(f.rel in ALLOWLIST) && !(f.rel in PENDING_MIGRATION))
      .flatMap((f) => findCatchOffenders(f.text).map((line) => `${f.rel}:${line}`))
    expect(offenders).toEqual([])
  })

  test("allowlist ve bekleyen göç gerekçeli, bayat değil, ihlal sayısı sabit", () => {
    for (const map of [ALLOWLIST, PENDING_MIGRATION]) {
      for (const [rel, { reason, count }] of Object.entries(map)) {
        expect(reason.length).toBeGreaterThanOrEqual(20)
        expect(existsSync(join(SRC, rel))).toBe(true)
        const f = files.find((x) => x.rel === rel)
        expect(f).toBeDefined()
        expect(findCatchOffenders(f!.text).length).toBe(count)
      }
    }
  })

  test("dışlanan dizinler gerekçeli ve bayat değil", () => {
    for (const [prefix, reason] of Object.entries(PREFIX_EXCLUDED)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      expect(allFiles.some((f) => f.rel.startsWith(prefix) && f.text.includes("branchFetch("))).toBe(true)
    }
  })

  test("sağlık kontrolü: tarama gerçekten dosya görüyor", () => {
    expect(allFiles.length).toBeGreaterThanOrEqual(300)
    expect(files.length).toBeGreaterThanOrEqual(40)
  })

  test("desen: ihlali yakalar, geçerli biçimleri geçirir", () => {
    const wrap = (catchPart: string) =>
      `async function f() {\n  try {\n    await branchFetch("/api/x")\n  } ${catchPart}\n}\n`
    expect(findCatchOffenders(wrap('catch {\n toast.error("Hata")\n }'))).toEqual([4])
    expect(findCatchOffenders(wrap('catch (err) {\n toast.error("Hata")\n }'))).toEqual([4])
    expect(
      findCatchOffenders(wrap('catch (err) {\n toast.error(branchFetchErrorMessage(err, "Hata"))\n }')),
    ).toEqual([])
    expect(
      findCatchOffenders(wrap('catch (err) {\n if (isBranchClosedSessionError(err)) return\n toast.error("Hata")\n }')),
    ).toEqual([])
    expect(findCatchOffenders(wrap("catch (e) {\n toast.error(e instanceof Error ? e.message : \"Hata\")\n }"))).toEqual([])
    expect(findCatchOffenders(wrap('catch (err) {\n console.error(err)\n toast.error("Hata")\n }'))).toEqual([4])
    expect(findCatchOffenders(wrap('catch (e: unknown) {\n toast.error("Hata")\n }'))).toEqual([4])
    expect(findCatchOffenders(wrap("catch {\n setOptions([])\n }"))).toEqual([])
    expect(findCatchOffenders(wrap('catch {\n // toast.error("Hata")\n }'))).toEqual([])
    expect(findCatchOffenders('try {\n await other("/x")\n} catch {\n toast.error("Hata")\n}')).toEqual([])
  })
})
