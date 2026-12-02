import { describe, expect, test } from "bun:test"

import { acquireModal, createModalCounter, isModalOpen } from "./modal-presence"

describe("createModalCounter (#1208)", () => {
  test("açılış ve kapanış", () => {
    const counter = createModalCounter()
    expect(counter.isOpen()).toBe(false)
    const release = counter.acquire()
    expect(counter.isOpen()).toBe(true)
    release()
    expect(counter.isOpen()).toBe(false)
  })

  test("iç içe modal: son modal kapanana kadar açık sayılır", () => {
    const counter = createModalCounter()
    const outer = counter.acquire()
    const inner = counter.acquire()
    inner()
    expect(counter.isOpen()).toBe(true)
    outer()
    expect(counter.isOpen()).toBe(false)
  })

  test("aynı release iki kez çağrılırsa bir kez sayılır", () => {
    const counter = createModalCounter()
    const outer = counter.acquire()
    const inner = counter.acquire()
    inner()
    inner()
    expect(counter.isOpen()).toBe(true)
    outer()
    expect(counter.isOpen()).toBe(false)
  })

  test("aboneler yalnız 0 ↔ 1 geçişinde haber alır", () => {
    const counter = createModalCounter()
    let calls = 0
    const unsubscribe = counter.subscribe(() => {
      calls += 1
    })
    const outer = counter.acquire()
    expect(calls).toBe(1)
    const inner = counter.acquire()
    inner()
    expect(calls).toBe(1)
    outer()
    expect(calls).toBe(2)

    unsubscribe()
    counter.acquire()()
    expect(calls).toBe(2)
  })
})

describe("kenar sayaçları (#1318)", () => {
  test("hasOpenSide yalnız o kenardan açılan Sheet'i sayar", () => {
    const counter = createModalCounter()
    const dialog = counter.acquire()
    expect(counter.hasOpenSide("right")).toBe(false)
    const sheet = counter.acquire("right")
    expect(counter.hasOpenSide("right")).toBe(true)
    expect(counter.hasOpenSide("bottom")).toBe(false)
    sheet()
    expect(counter.hasOpenSide("right")).toBe(false)
    dialog()
  })

  test("sağ Sheet üstündeki kenarsız modal sağ kenarı bozmaz", () => {
    const counter = createModalCounter()
    const sheet = counter.acquire("right")
    const alert = counter.acquire()
    expect(counter.hasOpenSide("right")).toBe(true)
    alert()
    expect(counter.hasOpenSide("right")).toBe(true)
    sheet()
    expect(counter.hasOpenSide("right")).toBe(false)
  })

  test("abone kenar sayacı 0 ↔ 1 geçtiğinde de haber alır, aksi hâlde almaz", () => {
    const counter = createModalCounter()
    let calls = 0
    counter.subscribe(() => {
      calls += 1
    })
    const dialog = counter.acquire()
    expect(calls).toBe(1)
    const sheet = counter.acquire("right")
    expect(calls).toBe(2)
    const sheet2 = counter.acquire("right")
    expect(calls).toBe(2)
    sheet2()
    sheet2()
    expect(calls).toBe(2)
    sheet()
    expect(calls).toBe(3)
    dialog()
    expect(calls).toBe(4)
  })
})

test("paylaşılan sayaç dışa açık fonksiyonlarla çalışır", () => {
  expect(isModalOpen()).toBe(false)
  const release = acquireModal()
  expect(isModalOpen()).toBe(true)
  release()
  expect(isModalOpen()).toBe(false)
})
