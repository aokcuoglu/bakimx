import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const src = readFileSync(join(import.meta.dir, "use-stalled-recovery.ts"), "utf8")

test("kanca kurtarma izleyicisini kurar ve temizleyicisini döndürür (#1309)", () => {
  expect(src).toContain("return watchBranchClosedRecovery(")
  expect(src).toContain("onStalled: () => setStalled(true)")
  expect(src).not.toContain("window.location")
})
