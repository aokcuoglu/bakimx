import { describe, expect, test } from "bun:test"
import { reinsertRow, withoutPending } from "./optimistic-rows"

const a = { id: "a" }
const b = { id: "b" }
const c = { id: "c" }

describe("reinsertRow", () => {
  test("satırı eski yerine geri koyar", () => {
    expect(reinsertRow([a, c], b, 1)).toEqual([a, b, c])
    expect(reinsertRow([b, c], a, 0)).toEqual([a, b, c])
    expect(reinsertRow([a, b], c, 2)).toEqual([a, b, c])
  })

  test("liste kısalmışsa sona, negatif dizinde başa koyar", () => {
    expect(reinsertRow([a], c, 5)).toEqual([a, c])
    expect(reinsertRow([b], a, -1)).toEqual([a, b])
  })

  test("satır zaten listedeyse ikinci kez eklemez", () => {
    expect(reinsertRow([a, b], b, 0)).toEqual([a, b])
  })
})

describe("withoutPending", () => {
  test("silinmesi süren satırları ayıklar", () => {
    expect(withoutPending([a, b, c], new Set(["b"]))).toEqual([a, c])
    expect(withoutPending([a, b], new Set())).toEqual([a, b])
  })
})
