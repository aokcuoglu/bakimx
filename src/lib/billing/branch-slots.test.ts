import { describe, expect, test } from "bun:test"
import {
  BranchSlotsExhaustedError,
  clampPaidBranchSlots,
  evaluateBranchSlots,
  MAX_EXTRA_BRANCH_SLOTS,
  TRIAL_BRANCH_SLOTS,
} from "./branch-slots"

describe("evaluateBranchSlots", () => {
  test("hak yoksa yeni şube açılamaz (ana şube sayılmaz)", () => {
    const s = evaluateBranchSlots({ customerWorkshopCount: 1, extraBranchSlots: 0, isTrialing: false })
    expect(s).toEqual({ used: 0, limit: 0, remaining: 0, canCreate: false })
  })

  test("hak varken açılır; dolunca durur", () => {
    expect(evaluateBranchSlots({ customerWorkshopCount: 2, extraBranchSlots: 2, isTrialing: false })).toMatchObject({
      used: 1,
      remaining: 1,
      canCreate: true,
    })
    expect(evaluateBranchSlots({ customerWorkshopCount: 3, extraBranchSlots: 2, isTrialing: false }).canCreate).toBe(false)
  })

  test("deneme hesabı ek şube hakkı almadan başlar", () => {
    expect(TRIAL_BRANCH_SLOTS).toBe(0)
    expect(evaluateBranchSlots({ customerWorkshopCount: 1, extraBranchSlots: 0, isTrialing: true }).canCreate).toBe(false)
  })

  test("admin'in verdiği hak denemede de geçerlidir", () => {
    expect(evaluateBranchSlots({ customerWorkshopCount: 1, extraBranchSlots: 1, isTrialing: true })).toMatchObject({
      limit: 1,
      canCreate: true,
    })
  })

  test("kullanım limiti aşıyorsa kalan 0, mevcut şubeler etkilenmez", () => {
    expect(evaluateBranchSlots({ customerWorkshopCount: 5, extraBranchSlots: 1, isTrialing: false })).toEqual({
      used: 4,
      limit: 1,
      remaining: 0,
      canCreate: false,
    })
  })
})

describe("clampPaidBranchSlots", () => {
  test("ücretli kısım yeni limite çekilir, negatif olmaz", () => {
    expect(clampPaidBranchSlots(3, 1)).toBe(1)
    expect(clampPaidBranchSlots(1, 5)).toBe(1)
    expect(clampPaidBranchSlots(2, 0)).toBe(0)
  })
})

test("hata kodu ve mesajı kullanım/limiti taşır", () => {
  const e = new BranchSlotsExhaustedError(2, 2)
  expect(e.code).toBe("branch_slots_exhausted")
  expect(e.message).toBe("Şube hakkınız doldu (2/2). Yeni şube için ek şube hakkı gerekir.")
  expect(MAX_EXTRA_BRANCH_SLOTS).toBe(20)
})
