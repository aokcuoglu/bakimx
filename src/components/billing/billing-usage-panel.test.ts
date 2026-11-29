import { describe, expect, test } from "bun:test"
import { creditsDescription, creditsMissingHint, MANAGE_MEMBERS_HREF } from "./billing-usage-panel"

describe("Krediler metni şubede yöneticiye yönlendirmez (#1110)", () => {
  test("şube: hangi rolde olursa olsun 'yöneticinizle görüşün' yok", () => {
    for (const shared of [true, false]) {
      const text = creditsDescription({ canPurchase: false, isAccountWorkshop: false, shared })
      expect(text).not.toContain("yöneticinizle")
      expect(text).toContain("aylık katalog hakkını")
    }
  })

  test("hesap atölyesinde yetkisiz üye yöneticiye yönlendirilir", () => {
    expect(creditsDescription({ canPurchase: false, isAccountWorkshop: true, shared: false })).toContain("yöneticinizle görüşün")
  })

  test("satın alabilen kullanıcıya yönlendirme yok; paylaşım ifadesi şube sayısına bağlı", () => {
    expect(creditsDescription({ canPurchase: true, isAccountWorkshop: true, shared: true })).toContain("hesabın tüm şubeleriyle paylaşılan")
    expect(creditsDescription({ canPurchase: true, isAccountWorkshop: true, shared: false })).not.toContain("paylaşılan")
  })

  test("kredi yokken alt satır: şubede ana şubeye, hesapta Paketler'e işaret eder", () => {
    expect(creditsMissingHint(false)).toContain("ana şubeden")
    expect(creditsMissingHint(false)).not.toContain("satın alabilirsiniz")
    expect(creditsMissingHint(true)).toContain("Paketler’den satın alabilirsiniz")
  })
})

describe("Üyeleri yönet ekip sayfasına gider (#1150)", () => {
  test("hedef ekip sayfası", () => {
    expect(MANAGE_MEMBERS_HREF).toBe("/settings/members-and-teams/members")
  })
})
