import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const src = readFileSync(join(import.meta.dir, "use-stalled-recovery.ts"), "utf8")

test("kanca kurtarma izleyicisini kurar ve temizleyicisini döndürür (#1309)", () => {
  expect(src).toContain("= watchBranchClosedRecovery(")
  expect(src).toContain("stop()")
  expect(src).toContain("onStalled: () => setStalled(true)")
  expect(src).not.toContain("window.location")
})

test("pasifken hiçbir şey yapmaz ve bağımlılıklar [recover, active]'tir (#1309)", () => {
  expect(src).toContain("if (!active) return")
  expect(src).toContain("[recover, active]")
  expect(src).toContain("setStalled(false)")
})
