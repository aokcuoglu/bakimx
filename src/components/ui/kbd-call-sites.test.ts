import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const SRC = join(import.meta.dir, "..", "..")
const UI_DIR = join(SRC, "components", "ui")

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return walk(full)
    return /\.tsx$/.test(name) ? [full] : []
  })
}

describe("ham <kbd> yasağı (#1331)", () => {
  test("components/ui dışında kısayol ipucu Kbd/KbdGroup ile çizilir", () => {
    const offenders = walk(SRC)
      .filter((f) => !f.startsWith(UI_DIR))
      .filter((f) => /<kbd[\s>]/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f))
    expect(offenders).toEqual([])
  })
})
