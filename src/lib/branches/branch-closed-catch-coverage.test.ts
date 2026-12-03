import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1303: `branchFetch` kurtarma kilidi yeniden kurulunca bekleyen çağrıyı
 * `BRANCH_CLOSED_SESSION_MESSAGE` ile reddeder (#1294). `try { …branchFetch(…) }
 * catch { toast.error("sabit metin") }` bu reddi yutar; kullanıcı kurtarma
 * metnini hiç görmez. Catch gövdesi metni `branchFetchErrorMessage(err, "yedek")`
 * ile kurmalı, `isBranchClosedSessionError(err)` ile ayırmalı ya da bilinçli sunucu
 * mesajı da taşıyorsa `userErrorMessage(err, "yedek")` (`@/lib/user-error`, #1354) kullanmalı;
 * yakalanan hatanın ham `.message`i yabancı metni ("Failed to fetch") geçirir ve muaf DEĞİLDİR;
 * bağlamayı yalnız `console.error`a vermek yetmez.
 *
 * Kural: taranan dosyada `branchFetch(` içeren bir try'ın catch'i, yorumsuz
 * gövdesinde dize/şablon sabiti taşıyor ve yukarıdakilerin hiçbirini yapmıyorsa
 * ihlaldir. Sabit içermeyen (sessiz) gövde serbesttir: arama/yoklama/seçenek yükleyiciler.
 *
 * Zincir kuralı (#1322, #1346: `.then<T>(`, `?.catch(`, `)!.catch(` ve `.then(a, onRejected)` dahil): kökü doğrudan `branchFetch(…)` olan `….then(…).catch(cb)` için `cb`
 * gövdesine aynı kural uygulanır (bağlama = ilk parametre). `res.json().catch(…)` gibi
 * başka köklü zincirler kapsam dışıdır.
 *
 * Kör noktalar:
 * - Dize/regex/şablon içindeki süslü parantez kaba eşleşmeyi şaşırtabilir.
 * - `branchFetch`i saran yardımcılar ve `Promise.all` köklü zincirler görünmez (#1322).
 * - Yalnız bayrak yazan zincir/catch (`setFailed(true)`) sabit içermediği için serbesttir.
 * - Bir değişkene atanıp sonra `.catch`lenen söz görünmez.
 * - Zincirdeki dize/regex içi parantez geriye doğru eşlemeyi şaşırtabilir.
 * - Sabit metin yalnız AYNI dosyada `const AD = "metin"` (şablon `${}` içermeyen) olarak
 *   bildirilmişse sabit sayılır (#1346); başka dosyadan içe aktarılan ya da `let`/parametre
 *   olarak gelen metin, nesne alanı (`MESSAGES.x`) ve türetilmiş metin görünmez.
 * - `.then(a, onRejected)` yalnız kökü doğrudan `branchFetch(…)` olan zincirde ve `onRejected`
 *   satır içi işlevse taranır; `.then(a, handler)` ile ayrı bildirilmiş işleyici görünmez.
 * - Sarmalayıcıdan başlayan zincirler (`wrap(branchFetch(…)).catch`) hâlâ görünmez.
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
  "components/billing/resend-verify-button.tsx": {
    reason:
      "catch yalnız setState(\"error\") durum değeri yazar; sabit metin render'da, kilit ekranı kapalı şube oturumu değil (#1322 kararı: sessiz)",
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

/** Yorum karakterlerini boşlukla değiştirir, satır sonlarını korur: ofset ve satır numaraları değişmez. */
function blankComments(code: string): string {
  const blank = (c: string) => c.replace(/[^\n]/g, " ")
  return code
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:"'`\\])(\/\/[^\n]*)/g, (_m, pre: string, c: string) => pre + blank(c))
}

const CONST_STRING_RE = /\bconst\s+([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=\s*(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`$]*`)\s*(?:as\s+const\s*)?(?:;|\n|$)/g

/** Dosyada dize sabiti olarak bildirilen const adları (#1346). */
function stringConsts(text: string): string[] {
  return [...blankComments(text).matchAll(CONST_STRING_RE)].map((m) => m[1])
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

/** Gövde sabit metin basıyor ve kurtarma metnini korumuyorsa ihlal. */
function isOffendingBody(body: string, consts: readonly string[] = []): boolean {
  const usesConst = consts.some((name) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])(?!\\s*:(?!:))`).test(body))
  if (!LITERAL_RE.test(body) && !usesConst) return false
  if (
    body.includes("branchFetchErrorMessage(") ||
    body.includes("isBranchClosedSessionError(") ||
    body.includes("userErrorMessage(")
  ) {
    return false
  }
  return true
}

/** İhlal eden catch'lerin 1 tabanlı satır numaraları. */
export function findCatchOffenders(text: string): number[] {
  const lines: number[] = []
  const consts = stringConsts(text)
  for (const m of text.matchAll(CATCH_RE)) {
    const closeBraceIdx = m.index!
    const openBraceIdx = m.index! + m[0].length - 1
    const tryOpen = matchBackward(text, closeBraceIdx)
    const catchEnd = matchForward(text, openBraceIdx)
    if (tryOpen < 0 || catchEnd < 0) continue
    const tryText = text.slice(tryOpen, closeBraceIdx)
    if (!tryText.includes("branchFetch(")) continue
    const body = stripComments(text.slice(openBraceIdx + 1, catchEnd))
    if (!isOffendingBody(body, consts)) continue
    lines.push(text.slice(0, closeBraceIdx).split("\n").length)
  }
  return lines
}

/** Parantez eşleştirme (geriye): `closeIdx` bir `)`; eşin `(` indeksi ya da -1. */
function matchParenBackward(text: string, closeIdx: number): number {
  let depth = 0
  for (let i = closeIdx; i >= 0; i--) {
    if (text[i] === ")") depth++
    else if (text[i] === "(" && --depth === 0) return i
  }
  return -1
}

function matchParenForward(text: string, openIdx: number): number {
  let depth = 0
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === "(") depth++
    else if (text[i] === ")" && --depth === 0) return i
  }
  return -1
}

/** `.catch(` noktasından zinciri geriye yürür; kök çağrı adını döner ("" = bulunamadı). */
function chainRoot(text: string, dotIdx: number): string {
  let i = dotIdx - 1
  for (;;) {
    while (i >= 0 && /\s/.test(text[i])) i--
    if (text[i] === "!") i--
    if (text[i] !== ")") return ""
    const open = matchParenBackward(text, i)
    if (open < 0) return ""
    let j = open - 1
    if (text[j] === ">") {
      let angle = 0
      let k = j
      for (; k >= 0; k--) {
        if (text[k] === ">" && text[k - 1] !== "=") angle++
        else if (text[k] === "<" && --angle === 0) break
      }
      if (k < 0) return ""
      j = k - 1
    }
    const end = j
    while (j >= 0 && /[\w$]/.test(text[j])) j--
    const name = text.slice(j + 1, end + 1)
    if (!name) return ""
    let k = j
    while (k >= 0 && /\s/.test(text[k])) k--
    if (text[k] !== ".") return name
    i = k - 1
    if (text[i] === "?") i--
  }
}

const CHAIN_CATCH_RE = /\??\.catch\s*\(/g
const CHAIN_THEN_RE = /\??\.then\s*(?:<[^()]*>)?\s*\(/g

/** `(` ile açılan çağrının üst düzey argüman metinleri. */
function splitArgs(text: string, openIdx: number, closeIdx: number): string[] {
  const args: string[] = []
  let depth = 0
  let quote = ""
  let start = openIdx + 1
  for (let i = openIdx + 1; i < closeIdx; i++) {
    const c = text[i]
    if (quote) {
      if (c === "\\") i++
      else if (c === quote) quote = ""
    } else if (c === '"' || c === "'" || c === "`") quote = c
    else if (c === "(" || c === "[" || c === "{") depth++
    else if (c === ")" || c === "]" || c === "}") depth--
    else if (c === "," && depth === 0) {
      args.push(text.slice(start, i))
      start = i + 1
    }
  }
  args.push(text.slice(start, closeIdx))
  return args
}

/** İkinci `.then` argümanı satır içi işlev gibi mi (`(…) =>`, `x =>`, `function`)? */
const FUNCTION_ARG_RE = /^\s*(?:async\s+)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)/

/** `branchFetch` köklü zincirler: { satır, ihlal mi }. */
function scanChains(source: string): { line: number; offender: boolean }[] {
  const text = blankComments(source)
  const consts = stringConsts(source)
  const out: { line: number; offender: boolean }[] = []
  const lineOf = (idx: number) => text.slice(0, idx).split("\n").length
  for (const m of text.matchAll(CHAIN_CATCH_RE)) {
    if (chainRoot(text, m.index!) !== "branchFetch") continue
    const openIdx = m.index! + m[0].length - 1
    const closeIdx = matchParenForward(text, openIdx)
    if (closeIdx < 0) continue
    const body = stripComments(text.slice(openIdx + 1, closeIdx))
    out.push({ line: lineOf(m.index!), offender: isOffendingBody(body, consts) })
  }
  // `.then(a, onRejected)`: ikinci argüman reddi işler (#1346).
  for (const m of text.matchAll(CHAIN_THEN_RE)) {
    if (chainRoot(text, m.index!) !== "branchFetch") continue
    const openIdx = m.index! + m[0].length - 1
    const closeIdx = matchParenForward(text, openIdx)
    if (closeIdx < 0) continue
    const args = splitArgs(text, openIdx, closeIdx)
    if (args.length < 2 || !FUNCTION_ARG_RE.test(args[1]) || !/=>|function/.test(args[1])) continue
    const body = stripComments(args[1])
    out.push({ line: lineOf(m.index!), offender: isOffendingBody(body, consts) })
  }
  // Aynı zincirde hem `.then(a, rej)` hem `.catch` varsa iki ayrı giriş sayılır (ikisi de ayrı işleyici).
  return out.sort((a, b) => a.line - b.line)
}

/** İhlal eden `.catch(` zincirlerinin satırları. */
export function findChainCatchOffenders(text: string): number[] {
  return scanChains(text).filter((c) => c.offender).map((c) => c.line)
}

/** try/catch ve zincir ihlalleri birlikte (satır sıralı). */
export function findOffenders(text: string): number[] {
  return [...findCatchOffenders(text), ...findChainCatchOffenders(text)].sort((a, b) => a - b)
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
      .flatMap((f) => findOffenders(f.text).map((line) => `${f.rel}:${line}`))
    expect(offenders).toEqual([])
  })

  test("allowlist ve bekleyen göç gerekçeli, bayat değil, ihlal sayısı sabit", () => {
    for (const map of [ALLOWLIST, PENDING_MIGRATION]) {
      for (const [rel, { reason, count }] of Object.entries(map)) {
        expect(reason.length).toBeGreaterThanOrEqual(20)
        expect(existsSync(join(SRC, rel))).toBe(true)
        const f = files.find((x) => x.rel === rel)
        expect(f).toBeDefined()
        expect(findOffenders(f!.text).length).toBe(count)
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

  test("sağlık kontrolü: branchFetch köklü .catch zincirleri bulunuyor", () => {
    const chains = files.flatMap((f) => scanChains(f.text))
    // Ölçüm (#1322): 22 zincir; yürüyüş bozulursa sessizce 0'a düşmesin.
    expect(chains.length).toBeGreaterThanOrEqual(21)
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
    expect(findCatchOffenders(wrap("catch (e) {\n toast.error(e instanceof Error ? e.message : \"Hata\")\n }"))).toEqual([4])
    expect(findCatchOffenders(wrap('catch (err) {\n toast.error(userErrorMessage(err, "Hata"))\n }'))).toEqual([])
    expect(findCatchOffenders(wrap('catch (err) {\n console.error(err)\n toast.error("Hata")\n }'))).toEqual([4])
    expect(findCatchOffenders(wrap('catch (e: unknown) {\n toast.error("Hata")\n }'))).toEqual([4])
    expect(findCatchOffenders(wrap("catch {\n setOptions([])\n }"))).toEqual([])
    expect(findCatchOffenders(wrap('catch {\n // toast.error("Hata")\n }'))).toEqual([])
    expect(findCatchOffenders('try {\n await other("/x")\n} catch {\n toast.error("Hata")\n}')).toEqual([])
  })

  test("desen: .catch zincirleri (#1322)", () => {
    expect(
      findChainCatchOffenders('branchFetch("/x")\n  .then((r) => r)\n  // karar notu\n  /* ek */\n  .catch(() => setX("Hata"))'),
    ).toEqual([5])
    const chain = (cb: string) => `void branchFetch("/api/x")\n  .then((r) => r.json())\n  .catch(${cb})\n`
    expect(findChainCatchOffenders(chain('() => { toast.error("Hata") }'))).toEqual([3])
    expect(findChainCatchOffenders(chain('(error: unknown) => { setX({ status: "upstream_error" }) }'))).toEqual([3])
    expect(findChainCatchOffenders(chain('(err) => { setX(branchFetchErrorMessage(err, "Hata")) }'))).toEqual([])
    expect(findChainCatchOffenders(chain('(err) => { if (isBranchClosedSessionError(err)) return; setX("Hata") }'))).toEqual([])
    expect(findChainCatchOffenders(chain('(e) => { setX(e.message) ; log("a") }'))).toEqual([3])
    expect(findChainCatchOffenders(chain('(err) => { setX(userErrorMessage(err, "Hata")) }'))).toEqual([])
    expect(findChainCatchOffenders(chain("() => {}"))).toEqual([])
    expect(findChainCatchOffenders(chain("() => { /* toast.error(\"Hata\") */ }"))).toEqual([])
    expect(findChainCatchOffenders(chain("() => { setFailed(true) }"))).toEqual([])
    expect(findChainCatchOffenders('const d = await res.json().catch(() => ({ a: "x" }))')).toEqual([])
    expect(findChainCatchOffenders('other("/x").catch(() => toast.error("Hata"))')).toEqual([])
    expect(
      findChainCatchOffenders('branchFetch(`/a?${f(g(1))}`)\n  .then((r) => {\n    return h(r)\n  })\n  .catch(() => setX("Hata"))'),
    ).toEqual([5])
  })

  test("desen: const mesaj, .then(a, onRejected), .then<T>, ?.catch, )!.catch (#1346)", () => {
    const tryWith = (pre: string, body: string) =>
      `${pre}\nasync function f() {\n  try {\n    await branchFetch("/api/x")\n  } catch (err) {\n    ${body}\n  }\n}\n`
    // const mesaj
    expect(findCatchOffenders(tryWith('const MSG = "Hata oluştu"', "toast.error(MSG)"))).toEqual([5])
    expect(findCatchOffenders(tryWith("const MSG = `Hata oluştu`", "setError(MSG)"))).toEqual([5])
    expect(findCatchOffenders(tryWith('const MSG = "Hata" as const', "toast.error(MSG)"))).toEqual([5])
    expect(findCatchOffenders(tryWith('const MSG = "Hata"', "toast.error(branchFetchErrorMessage(err, MSG))"))).toEqual([])
    expect(findCatchOffenders(tryWith('const MSG = "Hata"', "toast.error(userErrorMessage(err, MSG))"))).toEqual([])
    expect(findCatchOffenders(tryWith('const MSG = "Hata"', "setFailed(true)"))).toEqual([])
    expect(findCatchOffenders(tryWith('const MSG = "Hata"', "toast.error(OTHER_MSG)"))).toEqual([])
    expect(findCatchOffenders(tryWith('const MSG = "Hata"', "toast.error(x.MSG)"))).toEqual([])
    expect(findCatchOffenders(tryWith("const MSG = compute()", "toast.error(MSG)"))).toEqual([])
    // zincirde const
    expect(
      findChainCatchOffenders('const MSG = "Hata"\nbranchFetch("/x")\n  .then((r) => r)\n  .catch(() => setX(MSG))'),
    ).toEqual([4])
    // .then(a, onRejected)
    const then2 = (rej: string) => `void branchFetch("/api/x").then((r) => r.json(), ${rej})\n`
    expect(findChainCatchOffenders(then2('() => toast.error("Hata")'))).toEqual([1])
    expect(findChainCatchOffenders(then2('(err) => { toast.error(branchFetchErrorMessage(err, "Hata")) }'))).toEqual([])
    expect(findChainCatchOffenders(then2("() => setFailed(true)"))).toEqual([])
    expect(findChainCatchOffenders('branchFetch("/x").then((r) => ({ a: "x", b: 1 }))')).toEqual([])
    expect(findChainCatchOffenders('other("/x").then((r) => r, () => toast.error("Hata"))')).toEqual([])
    // .then<T>(
    expect(findChainCatchOffenders('branchFetch("/x")\n  .then<Foo>((r) => r.json())\n  .catch(() => setX("Hata"))')).toEqual([3])
    expect(findChainCatchOffenders('branchFetch("/x").then<Foo>((r) => r, () => setX("Hata"))')).toEqual([1])
    expect(
      findChainCatchOffenders('branchFetch("/x")\n.then<Record<string, Foo>>((r) => r.json())\n.catch(() => setX("Hata"))'),
    ).toEqual([3])
    // false positive korumaları: dönüş tipi jenerik virgülü ve dizedeki virgül
    expect(
      findChainCatchOffenders(
        'branchFetch("/x").then(async (r): Promise<Record<string, Foo>> => { setX("Tamam"); return r.json() })',
      ),
    ).toEqual([])
    expect(findChainCatchOffenders('branchFetch("/x").then((r) => r.ok ? "a,b" : "c")')).toEqual([])
    // nesne anahtarı const adıyla aynıysa kullanım sayılmaz
    expect(findCatchOffenders(tryWith('const MODE = "edit"', "setS({ MODE: 1 })"))).toEqual([])
    // ?.catch ve )!.catch
    expect(findChainCatchOffenders('branchFetch("/x")\n  .then((r) => r)\n  ?.catch(() => setX("Hata"))')).toEqual([3])
    expect(findChainCatchOffenders('branchFetch("/x")\n  .then((r) => r)!\n  .catch(() => setX("Hata"))')).toEqual([3])
    expect(findChainCatchOffenders('branchFetch("/x").then((r) => r)?.catch((err) => setX(branchFetchErrorMessage(err, "Hata")))')).toEqual([])
  })
})
