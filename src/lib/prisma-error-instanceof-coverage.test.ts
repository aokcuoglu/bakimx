import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { stripComments } from "./testing/strip-comments"

/**
 * #1274 (#1227 takibi) — "hata `code` taşıyorsa Prisma hatasıdır" çıkarımı yasak.
 *
 * Kapı hataları (`PlanWriteLockedError`, `PasswordChangeRequiredError`,
 * `InternalWorkshopAccessError`, kimlik hataları …) da `code` taşır. Catch
 * bloğunda `(e as { code?: string })?.code` okuyup "kod yoksa e.message'ı
 * kullanıcıya göster" demek, kodlu her yeni hata sınıfını genel mesaja düşürür
 * ya da her biri için ayrı istisna ister. Prisma hatası
 * `instanceof Prisma.PrismaClientKnownRequestError` ile ayırt edilir.
 *
 * Kapsam: `src/app/**` (test dosyaları hariç). `src/lib/prisma-errors.ts`
 * bilinçli duck-typing'dir ve kapsam dışıdır. Yakalananlar:
 *   - `as { code?: string … }` tip daraltması
 *   - `"code" in e` varlık denetimi
 * `=== "P2002"` gibi belirli bir Prisma kodunu `instanceof` sonrası karşılaştırmak serbesttir.
 */
const ROOT = join(import.meta.dir, "..", "app")

/** Dosya (src/app'e göre) → neden istisna. */
const ALLOWLIST: Record<string, string> = {
  "api/intakes/[id]/delivery-otp/verify/route.ts":
    "İstek GÖVDESİNİ (`{ code }` OTP alanı) daraltır; catch bloğunda hata çıkarımı değil.",
}

const PATTERNS: { name: string; re: RegExp }[] = [
  { name: "`as { code?: string }` daraltması", re: /\bas\s*\{[^}]*\bcode\??\s*:\s*string/ },
  { name: '`"code" in <hata>` denetimi', re: /["']code["']\s+in\s+\w+/ },
]

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|e2e)\.tsx?$/.test(name)) out.push(full)
  }
  return out
}

describe("Prisma hatası instanceof ile ayırt edilir (#1274)", () => {
  test("src/app altında `code` varlığından Prisma hatası çıkarımı yok", () => {
    const hits: string[] = []
    for (const file of walk(ROOT)) {
      const rel = file.slice(ROOT.length + 1)
      if (ALLOWLIST[rel]) continue
      const lines = stripComments(readFileSync(file, "utf8")).split("\n")
      lines.forEach((line, i) => {
        for (const p of PATTERNS) if (p.re.test(line)) hits.push(`${rel}:${i + 1} — ${p.name}`)
      })
    }
    expect(hits).toEqual([])
  })

  test("allowlist girdilerinin gerekçesi var ve dosya hâlâ desene giriyor", () => {
    for (const [rel, reason] of Object.entries(ALLOWLIST)) {
      expect(reason.length).toBeGreaterThanOrEqual(20)
      const src = stripComments(readFileSync(join(ROOT, rel), "utf8"))
      expect(PATTERNS.some((p) => src.split("\n").some((l) => p.re.test(l)))).toBe(true)
    }
  })

  test("desenler gerçek ihlalleri yakalar", () => {
    expect(PATTERNS[0].re.test("const c = (e as { code?: string })?.code")).toBe(true)
    expect(PATTERNS[1].re.test('!("code" in e)')).toBe(true)
    expect(PATTERNS[0].re.test("if (e instanceof Prisma.PrismaClientKnownRequestError)")).toBe(false)
  })
})
