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
})
