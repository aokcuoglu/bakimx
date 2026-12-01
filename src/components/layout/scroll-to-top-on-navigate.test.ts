import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8")

// #892 — gerçek davranış e2e/detail-scroll-top.e2e.ts'te; burada mekanizma sabitlenir.
describe("ScrollToTopOnNavigate (#892)", () => {
  const source = read("./scroll-to-top-on-navigate.tsx")

  test("yalnız pathname değişince en üste kaydırır", () => {
    expect(source).toContain("usePathname")
    expect(source).toContain('behavior: "instant"')
  })

  test("tam yükleme ve aynı yol sorgu+hash hizalar (#1207)", () => {
    expect(source).toContain("AlignHashOnFullLoad")
    expect(source).toContain("NavigationScroll")
    expect(source).toContain("shouldAlignOnFullLoad")
    expect(source).toContain("fullLoadHandled")
    expect(source).toContain("alignIfPresent: true")
    expect(source).toContain("<Suspense")
  })

  test("tarayıcı geri/ileri geçişinde konuma dokunmaz", () => {
    expect(source).toContain('"popstate"')
  })

  test("hash'li adreste hedefe dokunmaz", () => {
    expect(source).toContain("const { hash } = window.location")
    expect(source).toContain("hashTargetId()")
    expect(source).toContain("alignToHashWhenReady(id)")
    expect(source).toContain("shouldAlignOnNavigation")
  })

  test("kalıcı kabukta mount edilir", () => {
    expect(read("./app-shell.tsx")).toContain("<ScrollToTopOnNavigate />")
  })
})
