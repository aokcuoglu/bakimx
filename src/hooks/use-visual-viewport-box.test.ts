import { describe, expect, test } from "bun:test"
import { KEYBOARD_MIN_INSET, sheetViewportBox } from "./use-visual-viewport-box"

/** #1092 — klavye payı = yerleşim alanının altı − görünür alanın altı. */
describe("sheetViewportBox", () => {
  test("klavye kapalı: pay 0, kullanılabilir yükseklik görünür alan", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 844, visualOffsetTop: 0 })).toEqual({ bottom: 0, available: 844, keyboard: false })
  })

  test("klavye açık: görünür alan daralır, alt sayfa klavyenin üstüne çıkar", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 508, visualOffsetTop: 0 })).toEqual({ bottom: 336, available: 508, keyboard: true })
  })

  test("iOS görünür alanı kaydırınca (offsetTop) pay o kadar azalır", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 508, visualOffsetTop: 120 })).toEqual({ bottom: 216, available: 508, keyboard: true })
  })

  test("aşırı kaydırma / yuvarlama negatif pay üretmez, değerler tam sayı", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 800.4, visualOffsetTop: 60 })).toEqual({ bottom: 0, available: 800, keyboard: false })
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 507.6, visualOffsetTop: 0 })).toEqual({ bottom: 336, available: 508, keyboard: true })
  })

  // #1099 — alt sayfa klavye açıkken odak kipine geçer.
  test("adres çubuğu oynaması (< 150 px) klavye sayılmaz", () => {
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 760, visualOffsetTop: 0 }).keyboard).toBe(false)
    expect(sheetViewportBox({ layoutHeight: 844, visualHeight: 844 - KEYBOARD_MIN_INSET, visualOffsetTop: 0 }).keyboard).toBe(true)
  })
})
