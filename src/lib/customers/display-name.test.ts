import { describe, expect, test } from "bun:test"
import { buildCustomerName, fallbackFirstName, normalizeLastName } from "./display-name"

describe("buildCustomerName", () => {
  test("bireysel: ad/soyad değişince bayat fullName yerine yeni Ad Soyad döner (#1269)", () => {
    expect(
      buildCustomerName({ type: "individual", firstName: "Deniz", lastName: "Kaya", fullName: "Eski Ad" }),
    ).toBe("Deniz Kaya")
  })

  test("bireysel: yalnız ad değişirse de güncel", () => {
    expect(
      buildCustomerName({ type: "individual", firstName: "Deniz", lastName: "Kaya", fullName: "Ali Kaya" }),
    ).toBe("Deniz Kaya")
  })

  test("bireysel: soyadsız kayıt yalnız adı döner", () => {
    expect(buildCustomerName({ type: "individual", firstName: "Deniz", lastName: "", fullName: "Deniz" })).toBe("Deniz")
  })

  test("eski kayıt: ad/soyad boşsa fullName korunur", () => {
    expect(buildCustomerName({ type: "individual", firstName: "", lastName: null, fullName: " Ayşe Demir " })).toBe("Ayşe Demir")
  })

  test("kurumsal: firma adı, ad/soyad etkilemez", () => {
    expect(
      buildCustomerName({ type: "corporate", firstName: "A", lastName: "B", fullName: "X", companyName: " Örnek Ltd " }),
    ).toBe("Örnek Ltd")
  })

  test("eski kayıt: ad boş, soyad dolu, fullName tam ad -> tam ad korunur", () => {
    expect(buildCustomerName({ type: "individual", firstName: "", lastName: "Demir", fullName: "Ayşe Demir" })).toBe("Ayşe Demir")
  })

  test("ad boş, fullName de boşsa soyada düşer", () => {
    expect(buildCustomerName({ type: "individual", firstName: "", lastName: "Demir", fullName: "" })).toBe("Demir")
  })

  // Bilinçli ödünleşim: sunucu, soyadı kasten silinmiş kaydı eski tam adlı
  // kayıttan ayıramaz; ad doluysa ad+soyad esas alınır.
  test("ad dolu, soyad boş, eski fullName -> yalnız ad (soyad silinmiş sayılır)", () => {
    expect(buildCustomerName({ type: "individual", firstName: "Deniz", lastName: "", fullName: "Deniz Kaya" })).toBe("Deniz")
  })

  test("iç boşluklar tek boşluğa indirilir", () => {
    expect(buildCustomerName({ type: "individual", firstName: " Deniz   Can ", lastName: "  Kaya ", fullName: "" })).toBe("Deniz Can Kaya")
  })
})

describe("fallbackFirstName", () => {
  test("eski kayıt: soyad tam adın sonundaysa ön ek ad olur; iki kayıtta tam ad sabit", () => {
    const legacy = { firstName: "", lastName: "Soyad", fullName: "Eski Soyad" }
    const firstName = fallbackFirstName(legacy)
    expect(firstName).toBe("Eski")
    const saved = { type: "individual" as const, firstName, lastName: "Soyad", fullName: buildCustomerName({ type: "individual", ...legacy }) }
    expect(saved.fullName).toBe("Eski Soyad")
    expect(buildCustomerName({ ...saved, fullName: saved.fullName })).toBe("Eski Soyad")
  })

  test("tam ad soyadla bitmiyorsa ad boş kalır", () => {
    expect(fallbackFirstName({ firstName: "", lastName: "Demir", fullName: "Ayşe Yılmaz" })).toBeNull()
  })

  test("soyad boşsa tam ad ad olur", () => {
    expect(fallbackFirstName({ firstName: null, lastName: "", fullName: "Ayşe Demir" })).toBe("Ayşe Demir")
  })

  test("ad doluysa sadeleşmiş ad döner", () => {
    expect(fallbackFirstName({ firstName: "VELİ  CAN", lastName: "X", fullName: "" })).toBe("VELİ CAN")
  })

  test("Türkçe büyük/küçük harf duyarsız eşleşir", () => {
    expect(fallbackFirstName({ firstName: "", lastName: "IŞIK", fullName: "Ali ışık" })).toBe("Ali")
  })

  test("soyad sadeleştirilir, boşsa null", () => {
    expect(normalizeLastName(" Kaya   Demir ")).toBe("Kaya Demir")
    expect(normalizeLastName("  ")).toBeNull()
  })
})
