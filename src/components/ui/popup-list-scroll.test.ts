import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { POPUP_LIST_SELECTOR, isInScrollablePopupList, letPopupListScrollInModal } from "./popup-list-scroll"

function target(list: { scrollHeight: number; clientHeight: number } | null) {
  return {
    closest: (selector: string) => (selector === POPUP_LIST_SELECTOR ? list : null),
  }
}

describe("isInScrollablePopupList (#1141)", () => {
  test("taşan listenin içinden gelen olay geçer", () => {
    expect(isInScrollablePopupList(target({ scrollHeight: 900, clientHeight: 320 }))).toBe(true)
  })

  test("taşmayan liste kilidin altında kalır", () => {
    expect(isInScrollablePopupList(target({ scrollHeight: 320, clientHeight: 320 }))).toBe(false)
  })

  test("liste dışındaki alan (başlık, eylemler) kilidin altında kalır", () => {
    expect(isInScrollablePopupList(target(null))).toBe(false)
  })

  test("Element olmayan hedef (null, metin düğümü) güvenle reddedilir", () => {
    expect(isInScrollablePopupList(null)).toBe(false)
    expect(isInScrollablePopupList({ nodeType: 3 })).toBe(false)
  })
})

describe("letPopupListScrollInModal", () => {
  function fakeNode() {
    const listeners = new Map<string, (event: Event) => void>()
    const node = {
      addEventListener: (type: string, fn: (event: Event) => void) => listeners.set(type, fn),
      removeEventListener: (type: string) => listeners.delete(type),
    }
    return { node: node as unknown as HTMLElement, listeners }
  }

  function fire(fn: (event: Event) => void, list: { scrollHeight: number; clientHeight: number } | null) {
    let stopped = false
    fn({ target: target(list), stopPropagation: () => { stopped = true } } as unknown as Event)
    return stopped
  }

  test("wheel ve touchmove dinlenir; yalnız kaydırılabilir listede yayılım durur", () => {
    const { node, listeners } = fakeNode()
    const cleanup = letPopupListScrollInModal(node)
    expect([...listeners.keys()].sort()).toEqual(["touchmove", "wheel"])
    for (const fn of listeners.values()) {
      expect(fire(fn, { scrollHeight: 900, clientHeight: 320 })).toBe(true)
      expect(fire(fn, null)).toBe(false)
    }
    cleanup?.()
    expect(listeners.size).toBe(0)
  })

  test("null düğüm (unmount) sessizce geçilir", () => {
    expect(letPopupListScrollInModal(null)).toBeUndefined()
  })
})

test("Combobox ve Autocomplete popup'ları kaydırma köprüsüne bağlı", () => {
  for (const file of ["combobox.tsx", "autocomplete.tsx"]) {
    const source = readFileSync(join(import.meta.dir, file), "utf8")
    expect(source).toContain("ref={letPopupListScrollInModal}")
  }
  // Seçici, bileşenlerin gerçek liste slot'larıyla eşleşmeli.
  const combobox = readFileSync(join(import.meta.dir, "combobox.tsx"), "utf8")
  const autocomplete = readFileSync(join(import.meta.dir, "autocomplete.tsx"), "utf8")
  expect(combobox).toContain('data-slot="combobox-list"')
  expect(autocomplete).toContain('data-slot="autocomplete-list"')
})
