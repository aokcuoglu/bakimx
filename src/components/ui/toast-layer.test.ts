import { describe, expect, test } from "bun:test"

import {
  isToastFocused,
  keepOpenOnToastInteraction,
  matchesToastHotkey,
  TOAST_HOTKEY,
  TOASTER_SELECTOR,
  yieldEscapeToToastFocus,
} from "./toast-layer"

function fakeEvent(target: unknown, defaultPrevented = false) {
  const event = {
    defaultPrevented,
    target,
    preventDefault() {
      event.defaultPrevented = true
    },
  }
  return event
}

const inToaster = { closest: (sel: string) => (sel === TOASTER_SELECTOR ? {} : null) }
const outside = { closest: () => null }

describe("keepOpenOnToastInteraction", () => {
  test("toaster içindeki hedef: kapanma iptal edilir", () => {
    const e = fakeEvent(inToaster)
    keepOpenOnToastInteraction(e)
    expect(e.defaultPrevented).toBe(true)
  })

  test("toaster dışı hedef: dokunulmaz", () => {
    const e = fakeEvent(outside)
    keepOpenOnToastInteraction(e)
    expect(e.defaultPrevented).toBe(false)
  })

  test("çağıran önce preventDefault ettiyse karışmaz", () => {
    const e = fakeEvent(outside)
    keepOpenOnToastInteraction(e, (ev) => ev.preventDefault())
    expect(e.defaultPrevented).toBe(true)
  })

  test("çağıranın handler'ı önce çalışır", () => {
    const order: string[] = []
    const e = fakeEvent(inToaster)
    const original = e.preventDefault
    e.preventDefault = () => {
      order.push("prevent")
      original()
    }
    keepOpenOnToastInteraction(e, () => order.push("caller"))
    expect(order).toEqual(["caller", "prevent"])
  })

  test("null / Element olmayan hedef güvenli", () => {
    for (const t of [null, undefined, "x", {}]) {
      const e = fakeEvent(t)
      keepOpenOnToastInteraction(e)
      expect(e.defaultPrevented).toBe(false)
    }
  })
})

describe("matchesToastHotkey (#1208)", () => {
  test("sonner varsayılanıyla aynı kısayol", () => {
    expect([...TOAST_HOTKEY]).toEqual(["altKey", "KeyT"])
  })

  test("yalnız Alt+T eşleşir", () => {
    expect(matchesToastHotkey({ altKey: true, code: "KeyT" })).toBe(true)
    expect(matchesToastHotkey({ altKey: false, code: "KeyT" })).toBe(false)
    expect(matchesToastHotkey({ altKey: true, code: "KeyY" })).toBe(false)
    expect(matchesToastHotkey({ code: "KeyT" })).toBe(false)
  })
})

function fakeDoc(active: unknown) {
  return { activeElement: active as { closest?: (selector: string) => unknown } | null }
}

describe("isToastFocused (#1208)", () => {
  test("odak toaster içindeyse true", () => {
    expect(isToastFocused(fakeDoc(inToaster))).toBe(true)
  })

  test("odak dışarıda, yok ya da Element değilse false", () => {
    expect(isToastFocused(fakeDoc(outside))).toBe(false)
    expect(isToastFocused(fakeDoc(null))).toBe(false)
    expect(isToastFocused(fakeDoc({}))).toBe(false)
  })

  test("document olmayan ortamda (sunucu, bun test) false", () => {
    expect(isToastFocused()).toBe(false)
  })
})

describe("yieldEscapeToToastFocus (#1208)", () => {
  test("odak toast'tayken Escape diyaloğu kapatmaz", () => {
    const e = fakeEvent(null)
    yieldEscapeToToastFocus(e, undefined, fakeDoc(inToaster))
    expect(e.defaultPrevented).toBe(true)
  })

  test("odak diyalogdayken dokunulmaz", () => {
    const e = fakeEvent(null)
    yieldEscapeToToastFocus(e, undefined, fakeDoc(outside))
    expect(e.defaultPrevented).toBe(false)
  })

  test("çağıranın handler'ı önce çalışır", () => {
    const order: string[] = []
    const e = fakeEvent(null)
    const original = e.preventDefault
    e.preventDefault = () => {
      order.push("prevent")
      original()
    }
    yieldEscapeToToastFocus(e, () => order.push("caller"), fakeDoc(inToaster))
    expect(order).toEqual(["caller", "prevent"])
  })

  test("çağıran preventDefault ettiyse karışmaz", () => {
    let calls = 0
    const e = fakeEvent(null)
    const original = e.preventDefault
    e.preventDefault = () => {
      calls += 1
      original()
    }
    yieldEscapeToToastFocus(e, (ev) => ev.preventDefault(), fakeDoc(inToaster))
    expect(calls).toBe(1)
  })
})
