import { describe, expect, test } from "bun:test"
import { sheetViewportBox } from "./use-visual-viewport-box"

/** #1092 — klavye payı = yerleşim alanının altı − görünür alanın altı. */
describe("sheetViewportBox", () => {
  test("klavye kapalı: pay 0, kullanılabilir yükseklik görünür alan", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 844, visualOffsetTop: 0 })).toEqual({ bottom: 0, available: 844 })
  })

  test("klavye açık: görünür alan daralır, alt sayfa klavyenin üstüne çıkar", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 508, visualOffsetTop: 0 })).toEqual({ bottom: 336, available: 508 })
  })

  test("iOS görünür alanı kaydırınca (offsetTop) pay o kadar azalır", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 508, visualOffsetTop: 120 })).toEqual({ bottom: 216, available: 508 })
  })

  test("aşırı kaydırma / yuvarlama negatif pay üretmez, değerler tam sayı", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 800.4, visualOffsetTop: 60 })).toEqual({ bottom: 0, available: 800 })
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 507.6, visualOffsetTop: 0 })).toEqual({ bottom: 336, available: 508 })
  })
})
