import { describe, expect, test } from "bun:test"
import { normalizeCustomerNameKey } from "./name-key"

describe("normalizeCustomerNameKey (#1237)", () => {
  test("boşluk, büyük/küçük harf ve noktalama farkı aynı anahtarı verir", () => {
    const key = normalizeCustomerNameKey("ABC OTO")
    expect(key).toBe("abcoto")
    expect(normalizeCustomerNameKey("abcoto")).toBe(key)
    expect(normalizeCustomerNameKey("Abc Oto.")).toBe(key)
    expect(normalizeCustomerNameKey("  ABC-OTO  ")).toBe(key)
  })

  test("Türkçe harfler ASCII karşılığına katlanır", () => {
    expect(normalizeCustomerNameKey("IŞIK")).toBe("isik")
    expect(normalizeCustomerNameKey("ışık")).toBe("isik")
    expect(normalizeCustomerNameKey("isik")).toBe("isik")
    expect(normalizeCustomerNameKey("ÇAĞLAR GÜNDÜZ ÖZ")).toBe("caglargunduzoz")
    expect(normalizeCustomerNameKey("İSTANBUL")).toBe("istanbul")
  })

  test("aksanlı harfler aksansız eşleşir", () => {
    expect(normalizeCustomerNameKey("Renée")).toBe("renee")
  })

  test("rakamlar korunur", () => {
    expect(normalizeCustomerNameKey("ABC OTO 2")).toBe("abcoto2")
  })

  test("3 karakterden kısa anahtar boş döner", () => {
    expect(normalizeCustomerNameKey("Al")).toBe("")
    expect(normalizeCustomerNameKey("A.B")).toBe("")
    expect(normalizeCustomerNameKey("")).toBe("")
    expect(normalizeCustomerNameKey(null)).toBe("")
    expect(normalizeCustomerNameKey(undefined)).toBe("")
    expect(normalizeCustomerNameKey("Ali")).toBe("ali")
  })
})
