import { afterEach, describe, expect, test } from "bun:test"
import { BASE_UI_POPUP_SELECTOR, isBaseUIPopupOpen, yieldEscapeToBaseUIPopup } from "@/components/ui/base-ui-popup"

/**
 * #1359 — GetirBakım önerisi seçilince açılan kaynak penceresinde, seçimin
 * hemen ardından basılan Escape yutuluyordu: kapanış animasyonundaki (data-closed)
 * arama listesi hâlâ DOM'daydı ve "açık popup" sayılıyordu.
 */
const original = Object.getOwnPropertyDescriptor(globalThis, "document")

afterEach(() => {
  if (original) Object.defineProperty(globalThis, "document", original)
  else Reflect.deleteProperty(globalThis, "document")
})

function stubDocument(matches: (selector: string) => boolean) {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { querySelector: (selector: string) => (matches(selector) ? {} : null) },
  })
}

describe("Base UI popup Escape köprüsü", () => {
  test("seçici kapanmakta olan (data-closed) popup'ı saymaz", () => {
    expect(BASE_UI_POPUP_SELECTOR).toContain('[data-slot="combobox-content"]:not([data-closed])')
    expect(BASE_UI_POPUP_SELECTOR).toContain('[data-slot="autocomplete-content"]:not([data-closed])')
  })

  test("açık popup varken ilk Escape ona bırakılır, yoksa diyalog kapanır", () => {
    stubDocument(() => true)
    const held = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } } as unknown as KeyboardEvent
    expect(isBaseUIPopupOpen()).toBe(true)
    yieldEscapeToBaseUIPopup(held)
    expect(held.defaultPrevented).toBe(true)

    stubDocument(() => false)
    const free = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } } as unknown as KeyboardEvent
    expect(isBaseUIPopupOpen()).toBe(false)
    yieldEscapeToBaseUIPopup(free)
    expect(free.defaultPrevented).toBe(false)
  })
})
