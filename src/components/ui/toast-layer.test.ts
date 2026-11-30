import { describe, expect, test } from "bun:test"

import { keepOpenOnToastInteraction, TOASTER_SELECTOR } from "./toast-layer"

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
