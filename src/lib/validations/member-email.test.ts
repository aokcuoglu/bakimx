import { describe, expect, test } from "bun:test"
import { addMemberEmailSchema, addOwnEmailSchema, MEMBER_EMAIL_MAX_LENGTH } from "@/lib/validations/member-email"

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

describe("addOwnEmailSchema (#1449)", () => {
  test("e-posta normalize edilir, şifre olduğu gibi kalır", () => {
    const parsed = addOwnEmailSchema.safeParse({ email: "  Ali@Ornek.COM ", currentPassword: " Gizli 123 " })
    expect(parsed.success).toBe(true)
    expect(parsed.data?.email).toBe("ali@ornek.com")
    expect(parsed.data?.currentPassword).toBe(" Gizli 123 ")
  })

  test("boş şifre reddedilir", () => {
    const parsed = addOwnEmailSchema.safeParse({ email: "ali@ornek.com", currentPassword: "" })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe("Mevcut şifre gerekli")
  })

  test("geçersiz e-posta adres kuralıyla reddedilir", () => {
    const parsed = addOwnEmailSchema.safeParse({ email: "ali", currentPassword: "x" })
    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues[0]?.message).toBe("Geçerli bir e-posta adresi giriniz")
  })
})
