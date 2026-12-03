import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { BranchClosedBoundary, isBranchClosedError } from "./branch-closed-boundary"
import { BRANCH_CLOSED_DIGEST, BRANCH_CLOSED_REDIRECT_MESSAGE } from "@/lib/branches/branch-open"

/**
 * #1346: DOM ortamı (happy-dom) bilinçli EKLENMEDİ — `branchFetch` ve başka kod `typeof window`
 * ile dallanır; genel bir DOM binlerce sunucu testinin davranışını sessizce değiştirirdi, dosya
 * başına kayıt ise yeni bir bağımlılık ve React `act` kurulumu ister. İlk faz sunucu
 * çıktısıyla görünür: efekt çalışmadığı için `stalled=false`, yani dönen gösterge.
 * Zamanlayıcının mount'ta başlaması (efekt) DOM ister; zamanlama mantığı
 * `branch-closed-boundary-recovery.test.ts`te saf olarak, kaynak sözleşmesi aşağıda doğrulanır.
 */
describe("BranchClosedBoundary ilk faz (#1346)", () => {
  const html = renderToStaticMarkup(createElement(BranchClosedBoundary))

  test("başlık, yönlendirme metni ve dönen gösterge görünür", () => {
    expect(html).toContain("Çalıştığınız şube kapatıldı")
    expect(html).toContain(BRANCH_CLOSED_REDIRECT_MESSAGE)
    expect(html).toMatch(/<div aria-hidden="true"><div role="status" aria-label="Yükleniyor"[\s\S]*animate-spin/)
  })

  test("takılma fazı henüz yok: çıkış bağlantısı ve takılma metni çizilmez", () => {
    expect(html).not.toContain("Ana sayfaya git")
    expect(html).not.toContain("Yönlendirme tamamlanmadı")
    expect(html).not.toContain("<a ")
  })

  test("isBranchClosedError yalnız kapalı şube digest'ini tanır", () => {
    expect(isBranchClosedError({ digest: BRANCH_CLOSED_DIGEST })).toBe(true)
    expect(isBranchClosedError({ digest: "baska" })).toBe(false)
    expect(isBranchClosedError({})).toBe(false)
  })

  test("kaynak sözleşmesi: zamanlayıcı efektte (mount'ta) başlar ve temizlikte durur", () => {
    const hook = readFileSync(join(import.meta.dir, "..", "..", "hooks", "use-stalled-recovery.ts"), "utf8")
    const effect = hook.slice(hook.indexOf("useEffect("))
    expect(effect).toMatch(/watchBranchClosedRecovery\(\s*\{\s*recover/)
    expect(effect).toMatch(/return\s*\(\)\s*=>\s*\{[\s\S]*stop\(\)/)
    expect(effect).toMatch(/\[\s*recover\s*,\s*active\s*\]/)
  })
})
