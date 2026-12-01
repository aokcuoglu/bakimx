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

test("paylaşılan sayaç dışa açık fonksiyonlarla çalışır", () => {
  expect(isModalOpen()).toBe(false)
  const release = acquireModal()
  expect(isModalOpen()).toBe(true)
  release()
  expect(isModalOpen()).toBe(false)
})
