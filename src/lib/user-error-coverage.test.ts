import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1354: istemci catch'i yakalanan hatanın ham `.message`ini kullanıcıya basarsa
 * ağ hatasında "Failed to fetch", bozuk yanıtta JSON parse metni toast'a düşer.
 * Bilinçli sunucu mesajı `UserFacingError` fırlatılarak opt-in olur ve catch'te
 * `userErrorMessage(err, "Türkçe yedek")` (`@/lib/user-error`) ile okunur.
 *
 * Sunucu tarafı (`"use server"` action'ları) aynı sızıntıyı yapar: catch'te dönen
 * `error.message` Prisma/S3/kütüphane metnini istemciye taşır. Orada da aynı kural.
 *
 * Kural: `src/components`, `src/hooks` ve `src/app/**` altındaki `*actions.ts` dosyalarında `<id> instanceof Error ? <id>.message`
 * ve `<id> instanceof Error && <id>.message` yasak.
 *
 * Kör noktalar:
 * - `if (e instanceof Error) toast.error(e.message)` (koşul ile okuma ayrı ifade) görünmez.
 * - `String(err)`, `` `${err}` `` ve `err.message` okumasının `instanceof` koruması OLMADAN
 *   yapılması (ör. `(err as Error).message`) görünmez.
 * - `src/lib`, `route.ts` ve adı `actions.ts` ile bitmeyen `src/app` dosyaları taranmaz; ayrılmış değişken (`const msg = err.message`) görünmez.
 * - `console.*(` çağrısının içindeki eşleşme günlük satırıdır, sızıntı sayılmaz (yalnız
 *   aynı satırda `console.` varsa; çok satırlı console çağrısı yanlış pozitif verir).
 * - Yorumdaki örnek de eşleşir (yanlış pozitif): yorumda bu biçimi yazma.
 */
const SRC = join(import.meta.dir, "..")
const SCAN_DIRS = ["components", "hooks"]
/** `src/app` altında yalnız `*actions.ts` ("use server" action'ları). */
const ACTION_FILE_RE = /actions\.ts$/

/** Dosya (src'ye göreli) -> gerekçe (≥20 karakter). Boş kalmalı. */
const ALLOWLIST: Record<string, string> = {}

const LEAK_RE = /\b([A-Za-z_$][\w$]*)\s+instanceof\s+(?:[A-Za-z]*)Error\s*(?:\?|&&)\s*\1\.message\b/g

/** Tüm metin taranır (`\s` satır sonunu da kapsar): satıra bölünmüş üçlü ifade de yakalanır. */
export function findLeaks(text: string): number[] {
  const lines = text.split("\n")
  return [...text.matchAll(LEAK_RE)]
    .map((m) => text.slice(0, m.index).split("\n").length)
    .filter((line) => !/\bconsole\.\w+\(/.test(lines[line - 1]))
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) && !/\.e2e\.ts$/.test(entry)) out.push(full)
  }
  return out
}

const scanned = [
  ...SCAN_DIRS.flatMap((d) => walk(join(SRC, d))),
  ...walk(join(SRC, "app")).filter((f) => ACTION_FILE_RE.test(f)),
]
const files = scanned.map((f) => ({
  rel: f.slice(SRC.length + 1),
  text: readFileSync(f, "utf8"),
}))

describe("kullanıcıya yabancı e.message basma kapısı (#1354)", () => {
  test("sağlık: yeterince dosya taranıyor", () => {
    expect(files.length).toBeGreaterThan(200)
    expect(files.filter((f) => f.rel.startsWith("app/")).length).toBeGreaterThan(20)
    expect(files.some((f) => f.rel === "app/(app)/orders/actions.ts")).toBe(true)
  })

  test("instanceof Error ? e.message deseni yok", () => {
    const offenders = files
      .filter((f) => !(f.rel in ALLOWLIST))
      .flatMap((f) => findLeaks(f.text).map((line) => `${f.rel}:${line}`))
    expect(offenders).toEqual([])
  })

  test("allowlist gerekçeli ve bayat değil", () => {
    for (const [rel, reason] of Object.entries(ALLOWLIST)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      const file = files.find((f) => f.rel === rel)
      expect(file).toBeDefined()
      expect(findLeaks(file!.text).length).toBeGreaterThan(0)
    }
  })

  test("desen: ihlali yakalar, güvenli biçimleri geçirir", () => {
    expect(findLeaks('toast.error(e instanceof Error ? e.message : "Hata")')).toEqual([1])
    expect(findLeaks('const m = err instanceof Error && err.message ? err.message : ""')).toEqual([1])
    expect(findLeaks('toast.error(userErrorMessage(e, "Hata"))')).toEqual([])
    expect(findLeaks('if (e instanceof Error && e.name === "AbortError") return')).toEqual([])
    expect(findLeaks('a instanceof Error ? b.message : "x"')).toEqual([])
    expect(findLeaks('setX(\n  err instanceof Error\n    ? err.message\n    : "Hata"\n)')).toEqual([2])
    // günlük satırı sızıntı değil; dönen değer sızıntı
    expect(findLeaks('console.error("[x]", err instanceof Error ? err.message : err)')).toEqual([])
    expect(findLeaks('return { error: err instanceof Error ? err.message : "Hata" }')).toEqual([1])
    expect(findLeaks('console.error("x")\nreturn { error: e instanceof Error ? e.message : "H" }')).toEqual([2])
    expect(findLeaks('x = e instanceof TypeError ? e.message : "Hata"')).toEqual([1])
  })
})
