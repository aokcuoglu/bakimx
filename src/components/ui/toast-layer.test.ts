import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"

import {
  createScopeHandoff,
  duplicateToastIds,
  isToastFocused,
  keepOpenOnToastInteraction,
  matchesToastHotkey,
  MODAL_CONTENT_SELECTOR,
  shouldReturnFocusFromToast,
  TOAST_HOTKEY,
  TOAST_HOTKEY_HINT,
  TOAST_TOP_WHEN_MODAL_QUERY,
  toastHotkeyHint,
  toastPosition,
  toastVisibleCount,
  TOAST_VISIBLE_DEFAULT,
  nextHintPhase,
  toastHintAnchor,
  TOAST_TOP_LANE_PX,
  TOAST_TOP_MAX_HEIGHT_PX,
  TOAST_TOP_OFFSET_PX,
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
  test("canlı bölge yalnız announcing evresinde dolu", () => {
    expect(toastHotkeyHint("announcing")).toBe(TOAST_HOTKEY_HINT)
    expect(toastHotkeyHint("idle")).toBe("")
    expect(toastHotkeyHint("spent")).toBe("")
  })

  test("üste taşıma sorgusu alt navın lg:hidden kırılımıyla aynı", () => {
    expect(TOAST_TOP_WHEN_MODAL_QUERY).toBe("(max-width: 1023px)")
  })
})

const TOP = `calc(${TOAST_TOP_OFFSET_PX}px + env(safe-area-inset-top))`

describe("toastPosition (#1318, #1332)", () => {
  const cases: Array<[boolean, boolean, boolean, boolean, string]> = [
    // modalOpen, belowDesktop, rightSheetOpen, bottomSheetOpen
    [false, false, false, false, "bottom-right"],
    [false, true, false, false, "bottom-right"],
    [false, false, true, false, "bottom-right"],
    [false, false, false, true, "bottom-right"],
    [true, true, false, false, "top-center"],
    [true, true, true, false, "top-center"],
    [true, true, false, true, "top-center"],
    [true, true, true, true, "top-center"],
    [true, false, false, false, "bottom-right"],
    [true, false, true, false, "bottom-left"],
    [true, false, false, true, "top-right"],
    [true, false, true, true, "top-left"],
  ]
  for (const [modalOpen, belowDesktop, rightSheetOpen, bottomSheetOpen, expected] of cases) {
    test(`modal=${modalOpen} küçük=${belowDesktop} sağSheet=${rightSheetOpen} altSheet=${bottomSheetOpen} → ${expected}`, () => {
      expect(toastPosition({ modalOpen, belowDesktop, rightSheetOpen, bottomSheetOpen })).toBe(expected)
    })
  }

  test("alt Sheet bildirimi verilmezse eski davranış", () => {
    expect(toastPosition({ modalOpen: true, belowDesktop: false, rightSheetOpen: true })).toBe("bottom-left")
  })

  test("ipucu hapı seçilen köşenin yanında, aynı kenarda", () => {
    expect(toastHintAnchor("top-right")).toEqual({ right: "calc(24px + 356px + 8px)", top: TOP })
    expect(toastHintAnchor("top-left")).toEqual({ left: "calc(24px + 356px + 8px)", top: TOP })
  })

  test("üst köşelerde ipucunun üst payı sonner'a verilen TOAST_TOP_OFFSET_PX'i izler", () => {
    expect(TOP).toBe(`calc(${TOAST_TOP_OFFSET_PX}px + env(safe-area-inset-top))`)
    for (const position of ["top-left", "top-right", "top-center"] as const) {
      expect(toastHintAnchor(position).top).toBe(TOP)
    }
  })
})

describe("nextHintPhase (#1318)", () => {
  const on = { modalOpen: true, toastCount: 1, finePointer: true }

  test("modal + toast + ince işaretçi → duyuru", () => {
    expect(nextHintPhase("idle", on)).toBe("announcing")
  })

  test("modal oturumu başına bir kez: toast bitince harcanır, ikinci toast duyurulmaz", () => {
    expect(nextHintPhase("announcing", on)).toBe("announcing")
    expect(nextHintPhase("announcing", { ...on, toastCount: 0 })).toBe("spent")
    expect(nextHintPhase("spent", on)).toBe("spent")
  })

  test("modal kapanınca sıfırlanır, yeniden açılışta tekrar duyurulur", () => {
    expect(nextHintPhase("spent", { ...on, modalOpen: false })).toBe("idle")
    expect(nextHintPhase("announcing", { ...on, modalOpen: false })).toBe("idle")
    expect(nextHintPhase("idle", on)).toBe("announcing")
  })

  test("kaba işaretçide ya da toast yokken duyurulmaz", () => {
    expect(nextHintPhase("idle", { ...on, finePointer: false })).toBe("idle")
    expect(nextHintPhase("idle", { ...on, toastCount: 0 })).toBe("idle")
  })
})

describe("toastHintAnchor (#1318)", () => {
  test("ipucu ön toast'ın yanında: sağ altta solunda, sol altta sağında, üstte sağında", () => {
    expect(toastHintAnchor("bottom-right")).toEqual({ right: "calc(24px + 356px + 8px)", bottom: "24px" })
    expect(toastHintAnchor("bottom-left")).toEqual({ left: "calc(24px + 356px + 8px)", bottom: "24px" })
    expect(toastHintAnchor("top-center")).toEqual({ left: "calc(50% + 178px + 8px)", top: TOP })
  })

  test("telefon üst şeridi 100px = üst pay + toast azami 84px + 4px nefes", () => {
    expect(TOAST_TOP_LANE_PX).toBe(100)
    expect(TOAST_TOP_MAX_HEIGHT_PX).toBe(84)
    expect(TOAST_TOP_OFFSET_PX + TOAST_TOP_MAX_HEIGHT_PX + 4).toBe(TOAST_TOP_LANE_PX)
  })

  test("sonner üst payı hem mobileOffset (<600) hem offset (≥600) ile aynı sabitten gelir (#1334)", () => {
    const sonner = readFileSync("src/components/ui/sonner.tsx", "utf8")
    expect(sonner).toContain("${TOAST_TOP_OFFSET_PX}px + env(safe-area-inset-top)")
    expect(sonner).toContain("mobileOffset={TOASTER_MOBILE_OFFSET}")
    expect(sonner).toContain("offset={TOASTER_TOP_OFFSET}")
  })

  test("CSS aynı sayıları kullanır: palet şeridin altından başlar, üst toast kırpılır, odakta açılır (#1334)", () => {
    const palette = readFileSync("src/components/layout/global-search-box.module.css", "utf8")
    expect(palette).toContain(`env(safe-area-inset-top) + ${TOAST_TOP_LANE_PX}px`)
    const globals = readFileSync("src/app/globals.css", "utf8")
    const start = globals.indexOf(`@media ${TOAST_TOP_WHEN_MODAL_QUERY} {\n  [data-sonner-toaster][data-y-position="top"]`)
    expect(start).toBeGreaterThan(-1)
    let depth = 0
    let end = start
    for (let i = globals.indexOf("{", start); i < globals.length; i++) {
      if (globals[i] === "{") depth++
      if (globals[i] === "}" && --depth === 0) {
        end = i
        break
      }
    }
    const block = globals.slice(start, end)
    // Kırpma `[data-content]`te: toast'ta `overflow: hidden` kapatma düğmesini keser.
    expect(block).toMatch(/\[data-content\] \{\s*max-height: 70px;\s*overflow: hidden;/)
    expect(70 + 14).toBe(TOAST_TOP_MAX_HEIGHT_PX)
    expect(block).toContain("-webkit-line-clamp: 2")
    expect(block).toContain("-webkit-line-clamp: 1")
    expect(block).toContain(":focus-within [data-content]")
    expect(block).toContain('[data-expanded="true"] [data-content]')
    expect(block).not.toMatch(/\.cn-toast\[data-sonner-toast\] \{[^}]*overflow: hidden/)
  })
})

describe("duplicateToastIds (#1345)", () => {
  const SINGLE = "Çalıştığınız şube kapatıldı. Devam etmek için sayfayı yenileyin."

  test("sonner listesi yeniden eskiye: en eski (sondaki) kalır, diğerleri döner", () => {
    const toasts = [
      { id: 3, title: SINGLE },
      { id: 2, title: "Kaydedildi" },
      { id: 1, title: SINGLE },
      { id: 0, title: SINGLE },
    ]
    expect(duplicateToastIds(toasts, [SINGLE])).toEqual([1, 3])
  })

  test("tekil olmayan başlıklar tekrar etse de dokunulmaz", () => {
    const toasts = [
      { id: "b", title: "Kaydedildi" },
      { id: "a", title: "Kaydedildi" },
    ]
    expect(duplicateToastIds(toasts, [SINGLE])).toEqual([])
  })

  test("tek toast ya da boş liste: hiçbir şey kapatılmaz", () => {
    expect(duplicateToastIds([{ id: 1, title: SINGLE }], [SINGLE])).toEqual([])
    expect(duplicateToastIds([], [SINGLE])).toEqual([])
  })

  test("her tekil başlık için ayrı ayrı biri kalır", () => {
    const toasts = [
      { id: 4, title: "B" },
      { id: 3, title: "A" },
      { id: 2, title: "B" },
      { id: 1, title: "A" },
    ]
    expect(duplicateToastIds(toasts, ["A", "B"]).sort()).toEqual([3, 4])
  })
})

describe("toastVisibleCount (#1454)", () => {
  test("<1024px + modal açık: tek toast", () => {
    expect(toastVisibleCount({ modalOpen: true, belowDesktop: true })).toBe(1)
  })

  test("modal kapalı ya da ≥1024px: sonner varsayılanı", () => {
    expect(toastVisibleCount({ modalOpen: false, belowDesktop: true })).toBe(TOAST_VISIBLE_DEFAULT)
    expect(toastVisibleCount({ modalOpen: true, belowDesktop: false })).toBe(TOAST_VISIBLE_DEFAULT)
    expect(toastVisibleCount({ modalOpen: false, belowDesktop: false })).toBe(TOAST_VISIBLE_DEFAULT)
  })

  test("tek görünür toast yalnız toastPosition üst-orta iken", () => {
    for (const modalOpen of [true, false]) {
      for (const belowDesktop of [true, false]) {
        const top = toastPosition({ modalOpen, belowDesktop, rightSheetOpen: false }) === "top-center"
        expect(toastVisibleCount({ modalOpen, belowDesktop }) === 1).toBe(top)
      }
    }
  })
})
