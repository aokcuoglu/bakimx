import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

/**
 * #1354: istemci catch'i yakalanan hatanın ham `.message`ini kullanıcıya basarsa
 * ağ hatasında "Failed to fetch", bozuk yanıtta JSON parse metni toast'a düşer.
 * Bilinçli sunucu mesajı `UserFacingError` fırlatılarak opt-in olur ve catch'te
 * `userErrorMessage(err, "Türkçe yedek")` (`@/lib/user-error`) ile okunur.
 *
 * Kural: `src/components` ve `src/hooks` altında `<id> instanceof Error ? <id>.message`
 * ve `<id> instanceof Error && <id>.message` yasak.
 *
 * Kör noktalar:
 * - `if (e instanceof Error) toast.error(e.message)` (koşul ile okuma ayrı ifade) görünmez.
 * - `String(err)`, `` `${err}` `` ve `err.message` okumasının `instanceof` koruması OLMADAN
 *   yapılması (ör. `(err as Error).message`) görünmez.
 * - `src/lib` ve `src/app` taranmaz; ayrılmış değişken (`const msg = err.message`) görünmez.
 * - Yorumdaki örnek de eşleşir (yanlış pozitif): yorumda bu biçimi yazma.
 */
const SRC = join(import.meta.dir, "..")
const SCAN_DIRS = ["components", "hooks"]

/** Dosya (src'ye göreli) -> gerekçe (≥20 karakter). Boş kalmalı. */
const ALLOWLIST: Record<string, string> = {}

const LEAK_RE = /\b([A-Za-z_$][\w$]*)\s+instanceof\s+(?:[A-Za-z]*)Error\s*(?:\?|&&)\s*\1\.message\b/g

/** Tüm metin taranır (`\s` satır sonunu da kapsar): satıra bölünmüş üçlü ifade de yakalanır. */
export function findLeaks(text: string): number[] {
  return [...text.matchAll(LEAK_RE)].map((m) => text.slice(0, m.index).split("\n").length)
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

const files = SCAN_DIRS.flatMap((d) => walk(join(SRC, d))).map((f) => ({
  rel: f.slice(SRC.length + 1),
  text: readFileSync(f, "utf8"),
}))

describe("kullanıcıya yabancı e.message basma kapısı (#1354)", () => {
  test("sağlık: yeterince dosya taranıyor", () => {
    expect(files.length).toBeGreaterThan(200)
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
    expect(findLeaks('x = e instanceof TypeError ? e.message : "Hata"')).toEqual([1])
  })
})
