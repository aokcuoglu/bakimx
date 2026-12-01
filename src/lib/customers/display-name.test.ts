import { describe, expect, test } from "bun:test"
import { buildCustomerName } from "./display-name"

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
