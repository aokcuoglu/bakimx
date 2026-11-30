import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8")

// #1195 — sihirbaz AppShellChrome'a taşındı: mobil sheet kapansa da açık kalır.
describe("şube sihirbazı konumu (#1195)", () => {
  test("WorkspaceSwitcher sihirbazı çizmez, yalnız tetikler", () => {
    const source = read("./workspace-switcher.tsx")
    expect(source).not.toContain("<CreateBranchWizard")
    expect(source).toContain("onCreateBranch()")
  })

  test("Yeni şube öğesi mobil sheet'i kapatır", () => {
    const source = read("./workspace-switcher.tsx")
    const start = source.indexOf("onCreateBranch()")
    expect(source.slice(start - 200, start)).toContain("setOpenMobile(false)")
  })

  test("sihirbaz AppShellChrome'da çizilir", () => {
    expect(read("./app-shell.tsx")).toContain("<CreateBranchWizard")
  })
})
