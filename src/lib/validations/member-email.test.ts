import { describe, expect, test } from "bun:test"
import { addMemberEmailSchema, MEMBER_EMAIL_MAX_LENGTH } from "@/lib/validations/member-email"

describe("addMemberEmailSchema (#1442)", () => {
  test("e-posta trim'lenir ve küçük harfe çevrilir", () => {
    const parsed = addMemberEmailSchema.safeParse({ email: "  Ahmet@Atolye.COM " })
    expect(parsed.success).toBe(true)
    expect(parsed.data?.email).toBe("ahmet@atolye.com")
  })

  test("boş değer zorunluluk mesajıyla reddedilir", () => {
    const parsed = addMemberEmailSchema.safeParse({ email: "   " })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe("E-posta adresi zorunludur")
  })

  test.each(["ahmet", "a@b", "ahmet@", "@atolye.com"])("geçersiz biçim reddedilir: %s", (email) => {
    const parsed = addMemberEmailSchema.safeParse({ email })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe("Geçerli bir e-posta adresi giriniz")
  })

  test("üst sınırı aşan adres reddedilir", () => {
    const local = "a".repeat(64)
    const domain = `${"b".repeat(MEMBER_EMAIL_MAX_LENGTH)}.com`
    const parsed = addMemberEmailSchema.safeParse({ email: `${local}@${domain}` })
    expect(parsed.success).toBe(false)
  })
})
