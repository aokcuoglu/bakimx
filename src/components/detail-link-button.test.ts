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
