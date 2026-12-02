import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

const src = readFileSync("src/components/vehicles/vehicle-passport.tsx", "utf8")

describe("vehicle-passport paylaşım kartı (#1375)", () => {
  test("ikon düğmeler duruma göre erişilebilir ad taşır", () => {
    expect(src).toContain('aria-label={t.isActive ? "Deaktif et" : "Aktif et"}')
    expect(src).toContain('aria-label="Sil"')
  })

  test("oluşturma formu react-hook-form + zod kullanır, ham label yok", () => {
    expect(src).toContain("useForm<PassportLinkValues>")
    expect(src).toContain("zodResolver(passportLinkSchema)")
    expect(src).toContain("FormField")
    expect(src).not.toMatch(/<label[\s>]/)
  })
})
