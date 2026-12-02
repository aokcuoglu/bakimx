import { describe, expect, test } from "bun:test"

import {
  createScopeHandoff,
  isToastFocused,
  keepOpenOnToastInteraction,
  matchesToastHotkey,
  MODAL_CONTENT_SELECTOR,
  shouldReturnFocusFromToast,
  TOAST_HOTKEY,
  TOAST_HOTKEY_HINT,
  TOAST_TOP_WHEN_MODAL_QUERY,
  toastHotkeyHint,
  TOASTER_SELECTOR,
  toastFocusRestoreTarget,
  topmostOpenModal,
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

// Sahte düğümler: modal yalnız kendi `members`ını içerir; belge sırası `openModals`.
type FakeModal = { name: string; members: unknown[]; contains(other: unknown): boolean }
function fakeModal(name: string, ...members: unknown[]): FakeModal {
  return { name, members, contains: (other) => members.includes(other) }
}
function fakeNode(modal: FakeModal | null, isConnected = true) {
  const node = {
    isConnected,
    closest: (selector: string) => (selector === MODAL_CONTENT_SELECTOR ? modal : null),
  }
  modal?.members.push(node)
  return node
}
function modalDoc(...openModals: FakeModal[]) {
  const selectors: string[] = []
  return {
    selectors,
    querySelectorAll(selector: string) {
      selectors.push(selector)
      return openModals
    },
  }
}

describe("toast odak dönüşü hedefi (#1208)", () => {
  test("en üstteki açık modal belge sırasındaki sonuncudur", () => {
    const outer = fakeModal("sheet")
    const inner = fakeModal("alert")
    const doc = modalDoc(outer, inner)
    expect(topmostOpenModal(doc)).toBe(inner)
    expect(topmostOpenModal(modalDoc())).toBeNull()
    // Yalnız açık, paylaşılan modal Content'leri sorulur (Popover'ın role=dialog'u değil).
    expect(doc.selectors[0]).toContain('[data-slot="alert-dialog-content"][data-state="open"]')
    expect(doc.selectors[0]).not.toContain("role=")
  })

  test("iç içe modal: dıştaki modala düşen odak iç modala geri alınır", () => {
    const outer = fakeModal("sheet")
    const inner = fakeModal("alert")
    const returnTarget = fakeNode(inner)
    const outerButton = fakeNode(outer)
    expect(shouldReturnFocusFromToast(outerButton, returnTarget, modalDoc(outer, inner))).toBe(true)
  })

  test("odak returnTarget'ın modalına geçtiyse karışılmaz", () => {
    const inner = fakeModal("alert")
    const returnTarget = fakeNode(inner)
    const sibling = fakeNode(inner)
    expect(shouldReturnFocusFromToast(sibling, returnTarget, modalDoc(inner))).toBe(false)
  })

  test("arka sayfaya çıkan odak geri alınır", () => {
    const dialog = fakeModal("dialog")
    expect(shouldReturnFocusFromToast(fakeNode(null), fakeNode(dialog), modalDoc(dialog))).toBe(true)
  })

  test("returnTarget kopmuşsa ölçüt en üstteki açık modal", () => {
    const outer = fakeModal("sheet")
    const inner = fakeModal("alert")
    const stale = fakeNode(outer, false)
    expect(shouldReturnFocusFromToast(fakeNode(inner), stale, modalDoc(outer, inner))).toBe(false)
    expect(shouldReturnFocusFromToast(fakeNode(outer), null, modalDoc(outer, inner))).toBe(true)
  })

  test("açık modal yoksa odağa dokunulmaz", () => {
    expect(shouldReturnFocusFromToast(fakeNode(null), null, modalDoc())).toBe(false)
  })

  test("dönüş hedefi: bağlı returnTarget, yoksa en üstteki açık modal", () => {
    const outer = fakeModal("sheet")
    const inner = fakeModal("alert")
    const returnTarget = fakeNode(outer)
    expect(toastFocusRestoreTarget(returnTarget, modalDoc(outer, inner))).toBe(returnTarget)
    expect(toastFocusRestoreTarget(fakeNode(outer, false), modalDoc(outer, inner))).toBe(inner)
    expect(toastFocusRestoreTarget(null, modalDoc(outer, inner))).toBe(inner)
    expect(toastFocusRestoreTarget(null, modalDoc())).toBeNull()
  })
})

describe("köprü kalkarken tuzak devri (#1208)", () => {
  // Radix yığından çıkmayı setTimeout(0) ile geciktirir; o pencerede diyaloğun
  // tuzağı hâlâ duraklıdır ve son kontrolden ileri Tab odağı dışarı bırakır.
  test("pencere açıkken diyaloğun dışına düşen odak geri alınır", () => {
    const dialog = fakeModal("dialog")
    const handoff = createScopeHandoff()
    handoff.begin()
    expect(handoff.shouldReclaim(fakeNode(null), modalDoc(dialog))).toBe(true)
    expect(handoff.shouldReclaim(fakeNode(dialog), modalDoc(dialog))).toBe(false)
  })

  test("pencere kapalıyken (tuzak açık ya da köprü yok) odağa karışılmaz", () => {
    const dialog = fakeModal("dialog")
    const handoff = createScopeHandoff()
    expect(handoff.shouldReclaim(fakeNode(null), modalDoc(dialog))).toBe(false)
    handoff.begin()
    handoff.end()
    expect(handoff.isPending()).toBe(false)
    expect(handoff.shouldReclaim(fakeNode(null), modalDoc(dialog))).toBe(false)
  })

  test("iç içe modalda ölçüt en üstteki modaldır", () => {
    const outer = fakeModal("sheet")
    const inner = fakeModal("alert")
    const handoff = createScopeHandoff()
    handoff.begin()
    expect(handoff.shouldReclaim(fakeNode(outer), modalDoc(outer, inner))).toBe(true)
    expect(handoff.shouldReclaim(fakeNode(inner), modalDoc(outer, inner))).toBe(false)
  })

  test("açık modal yoksa pencere açık olsa da odağa karışılmaz", () => {
    const handoff = createScopeHandoff()
    handoff.begin()
    expect(handoff.shouldReclaim(fakeNode(null), modalDoc())).toBe(false)
  })
})

describe("toast kısayol ipucu ve yerleşim sorgusu (#1289)", () => {
  test("ipucu yalnız modal açık ve toast varken", () => {
    expect(toastHotkeyHint(true, 1)).toBe(TOAST_HOTKEY_HINT)
    expect(toastHotkeyHint(true, 3)).toBe(TOAST_HOTKEY_HINT)
  })

  test("modal yok ya da toast yoksa boş", () => {
    expect(toastHotkeyHint(false, 1)).toBe("")
    expect(toastHotkeyHint(true, 0)).toBe("")
    expect(toastHotkeyHint(false, 0)).toBe("")
  })

  test("üste taşıma sorgusu alt navın lg:hidden kırılımıyla aynı", () => {
    expect(TOAST_TOP_WHEN_MODAL_QUERY).toBe("(max-width: 1023px)")
  })
})
