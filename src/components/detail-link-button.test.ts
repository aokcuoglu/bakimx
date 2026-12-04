import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// #1364: AGENTS.md → `<Link><Button>` yerine `<Button asChild><Link>`.
const FILES = [
  "parts/part-detail.tsx",
  "suppliers/supplier-detail.tsx",
  "reminders/reminder-detail.tsx",
  "vehicles/vehicle-detail.tsx",
]

describe("detay sayfaları Link>Button sarmalaması", () => {
  for (const f of FILES) {
    test(f, () => {
      const src = readFileSync(join(import.meta.dir, f), "utf8")
      expect(/<Link\b[^>]*>\s*<Button\b/.test(src)).toBe(false)
    })
  }
})

// #1379: parça listesi mobil kartında iç içe <a>, parça detayında 390 px taşması.
describe("parça listesi ve detay (#1379)", () => {
  const read = (f: string) => readFileSync(join(import.meta.dir, f), "utf8")

  test("mobil kart bir Link içine sarılmaz; tedarikçi bağlantısı üstte kalır", () => {
    const src = read("parts/parts-list.tsx")
    expect(/<Link\b[^>]*>\s*<Card\b/.test(src)).toBe(false)
    expect(src).toContain("after:absolute after:inset-0")
    expect(/<Link href=\{`\/suppliers\/[^`]*`\}\s+className="[^"]*\brelative z-10\b/.test(src)).toBe(true)
  })

  test("parça detay eylem satırı sarılır", () => {
    expect(read("parts/part-detail.tsx")).toContain('<div className="flex flex-wrap gap-2">')
  })
})
