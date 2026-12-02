import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { captureOpener, findParentModals, openerCandidates } from "@/hooks/use-opener-focus"
import { returnFocusTo } from "@/hooks/use-return-focus"

function fakeEvent() {
  const event = { defaultPrevented: false, preventDefault: () => { event.defaultPrevented = true } }
  return event
}

function fakeElement(isConnected: boolean, menuTriggerId?: string) {
  const calls: number[] = []
  return {
    isConnected,
    calls,
    focus: () => void calls.push(1),
    closest: (selector: string) =>
      selector === '[role="menu"]' && menuTriggerId ? { getAttribute: () => menuTriggerId } : null,
  }
}

function fakeDoc(active: unknown, byId: Record<string, unknown> = {}) {
  const body = {}
  return { body, activeElement: active ?? body, getElementById: (id: string) => byId[id] ?? null }
}

test("kontrollü pencere kapanınca odak açan düğmeye döner", () => {
  const button = fakeElement(true)
  const snapshot = captureOpener(fakeDoc(button))
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(snapshot, fakeDoc(null)))).toBe(true)
  expect(event.defaultPrevented).toBe(true)
  expect(button.calls).toHaveLength(1)
})

test("BODY açan öğe sayılmaz; Radix varsayılanı sürer", () => {
  const snapshot = captureOpener(fakeDoc(null))
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(snapshot, fakeDoc(null)))).toBe(false)
  expect(event.defaultPrevented).toBe(false)
})

test("açan öğe DOM'dan kalkmışsa odak verilmez", () => {
  const gone = fakeElement(false)
  const snapshot = captureOpener(fakeDoc(gone))
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(snapshot, fakeDoc(null)))).toBe(false)
  expect(gone.calls).toHaveLength(0)
  expect(event.defaultPrevented).toBe(false)
})

test("menü maddesinden açılınca madde kalkar, odak menünün tetikleyicisine döner", () => {
  const item = fakeElement(false, "menu-trigger")
  const trigger = fakeElement(true)
  const snapshot = captureOpener(fakeDoc(item))
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(snapshot, fakeDoc(null, { "menu-trigger": trigger })))).toBe(true)
  expect(trigger.calls).toHaveLength(1)
  expect(item.calls).toHaveLength(0)
})

test("açan öğe ve menü tetikleyicisi kalkmışsa kalıcı yedeğe dönülür (mobil sheet)", () => {
  const item = fakeElement(false, "menu-trigger")
  const headerTrigger = fakeElement(true)
  const snapshot = captureOpener(fakeDoc(item))
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(snapshot, fakeDoc(null), () => headerTrigger))).toBe(true)
  expect(headerTrigger.calls).toHaveLength(1)
})

test("açan öğe bağlıyken yedek kullanılmaz (masaüstü değişmez)", () => {
  const button = fakeElement(true)
  const headerTrigger = fakeElement(true)
  const snapshot = captureOpener(fakeDoc(button))
  expect(returnFocusTo(fakeEvent(), openerCandidates(snapshot, fakeDoc(null), () => headerTrigger))).toBe(true)
  expect(button.calls).toHaveLength(1)
  expect(headerTrigger.calls).toHaveLength(0)
})

// Kaynak kapısı: üç paylaşılan içerik bileşeni de mekanizmayı bağlar; çağıranın
// onCloseAutoFocus'ı hook içinde önce çalışır (ezilmez).
for (const file of ["dialog", "sheet", "alert-dialog"]) {
  test(`ui/${file}.tsx odak dönüşünü bağlar ve Escape guard'ını korur`, () => {
    const source = readFileSync(`src/components/ui/${file}.tsx`, "utf8")
    expect(source).toContain("useOpenerFocus(onOpenAutoFocus, onCloseAutoFocus")
    expect(source).toContain("onOpenAutoFocus={openerFocus.onOpenAutoFocus}")
    expect(source).toContain("onCloseAutoFocus={openerFocus.onCloseAutoFocus}")
    // #1208: çağıranın handler'ı toast-odak halkasından geçip guard'a ulaşır.
    expect(source).toContain("yieldEscapeToBaseUIPopup(event, (e) => yieldEscapeToToastFocus(e, onEscapeKeyDown))")
  })
}

// Gerçek yaşam döngüsü: sarmalayıcı sayfa çizilirken (kapalı, odak BODY) kurulur;
// açan düğme sonradan odaklanır; açılış handler'ı yakalar; kapanışta dönülür.
test("kapalıyken kurulan sarmalayıcı açılışta yakalar, kapanışta döner", () => {
  const doc = fakeDoc(null)
  const created = captureOpener(doc)
  expect(created.element).toBeNull()
  const button = fakeElement(true)
  doc.activeElement = button
  const atOpen = captureOpener(doc)
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(atOpen, fakeDoc(null)), { preventScroll: true })).toBe(true)
  expect(button.calls).toHaveLength(1)
})

// #1330: açılışta odak BODY'deyse (gönderimle devre dışı kalan düğme) sondaki yedek üst modaldır.
test("açan öğe yoksa odak üstteki açık modalın içeriğine döner", () => {
  const sheet = fakeElement(true)
  const alert = fakeElement(true)
  const scope = { querySelectorAll: () => [sheet, alert] }
  expect(findParentModals(scope, alert)).toEqual([sheet])
  const snapshot = captureOpener(fakeDoc(null), findParentModals(scope, alert))
  expect(returnFocusTo(fakeEvent(), openerCandidates(snapshot, fakeDoc(null)))).toBe(true)
  expect(sheet.calls).toHaveLength(1)
})

test("üst modal yoksa ya da açan öğe sağlamsa yedek devreye girmez", () => {
  const alert = fakeElement(true)
  expect(findParentModals({ querySelectorAll: () => [alert] }, alert)).toEqual([])
  const sheet = fakeElement(true)
  const button = fakeElement(true)
  const snapshot = captureOpener(fakeDoc(button), [sheet])
  returnFocusTo(fakeEvent(), openerCandidates(snapshot, fakeDoc(null)))
  expect(button.calls).toHaveLength(1)
  expect(sheet.calls).toHaveLength(0)
})

test("tüm alt modallar en yakın önce kaydedilir; Sheet kalktıysa Dialog'a dönülür", () => {
  const dialog = fakeElement(true)
  const sheet = fakeElement(false)
  const alert = fakeElement(true)
  const parents = findParentModals({ querySelectorAll: () => [dialog, sheet, alert] }, alert)
  expect(parents).toEqual([sheet, dialog])
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(captureOpener(fakeDoc(null), parents), fakeDoc(null)))).toBe(true)
  expect(dialog.calls).toHaveLength(1)
})

test("üst modal kapanışta DOM'dan kalktıysa dönüş yok, Radix varsayılanı durmaz", () => {
  const sheet = fakeElement(false)
  const event = fakeEvent()
  expect(returnFocusTo(event, openerCandidates(captureOpener(fakeDoc(null), [sheet]), fakeDoc(null)))).toBe(false)
  expect(event.defaultPrevented).toBe(false)
})

test("çağıranın kalıcı yedeği üst modalın önüne geçer", () => {
  const sheet = fakeElement(true)
  const stable = fakeElement(true)
  const snapshot = captureOpener(fakeDoc(null), [sheet])
  expect(returnFocusTo(fakeEvent(), openerCandidates(snapshot, fakeDoc(null), () => stable))).toBe(true)
  expect(stable.calls).toHaveLength(1)
  expect(sheet.calls).toHaveLength(0)
})

test("devre dışı açan öğe atlanır, odak üst modala düşer", () => {
  const button = { ...fakeElement(true), disabled: true }
  const sheet = fakeElement(true)
  const event = fakeEvent()
  const snapshot = captureOpener(fakeDoc(button), [sheet])
  expect(returnFocusTo(event, openerCandidates(snapshot, fakeDoc(null)))).toBe(true)
  expect(button.calls).toHaveLength(0)
  expect(sheet.calls).toHaveLength(1)
})

test("Popover benzeri role=dialog düğümü modal içerik sayılmaz", () => {
  const popover = fakeElement(true)
  const alert = fakeElement(true)
  const selectors: string[] = []
  const scope = {
    querySelectorAll: (selector: string) => {
      selectors.push(selector)
      return selector.includes("role=") ? [popover, alert] : [alert]
    },
  }
  expect(findParentModals(scope, alert)).toEqual([])
  expect(selectors[0]).toContain('data-slot="sheet-content"')
  expect(selectors[0]).not.toContain("role=")
})
