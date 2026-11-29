import { describe, expect, it } from "bun:test"
import { resolvePurchaseSellPrice } from "./purchase-sell-price"

describe("resolvePurchaseSellPrice", () => {
  it("order.edit yetkisi varsa gönderilen satış fiyatı kullanılır", () => {
    expect(resolvePurchaseSellPrice(15000, 10000, true)).toBe(15000)
  })

  it("yetkisiz çağıranın unitPrice'ı yok sayılır, satış fiyatı alıştan dolar", () => {
    expect(resolvePurchaseSellPrice(1, 10000, false)).toBe(10000)
  })

  it("fiyat gönderilmediyse yetkiden bağımsız alıştan dolar", () => {
    expect(resolvePurchaseSellPrice(undefined, 10000, true)).toBe(10000)
    expect(resolvePurchaseSellPrice(undefined, 10000, false)).toBe(10000)
  })

  it("0 TL satış fiyatı geçerli bir değerdir", () => {
    expect(resolvePurchaseSellPrice(0, 10000, true)).toBe(0)
  })
})
