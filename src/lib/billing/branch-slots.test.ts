import { describe, expect, test } from "bun:test"
import {
  applyPurchasedBranchSlots,
  branchPurchaseAvailability,
  BranchSlotsExhaustedError,
  effectivePaidBranchSlots,
  maxPurchasableBranchSlots,
  clampPaidBranchSlots,
  evaluateBranchSlots,
  evaluateFirstPurchaseBranchSlots,
  getOrderAddedBranchSlots,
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

describe("applyPurchasedBranchSlots (#1087)", () => {
  test("limit ve ücretli kısım adet kadar artar; tanımlı haklar ücretli sayılmaz", () => {
    expect(applyPurchasedBranchSlots({ extra: 0, paid: 0, delta: 3 })).toEqual({ extraBranchSlots: 3, paidBranchSlots: 3, clamped: false })
    // 2 tanımlı (ücretsiz) + 1 ücretli = 3; +2 satın alma → 5 limit, 3 ücretli.
    expect(applyPurchasedBranchSlots({ extra: 3, paid: 1, delta: 2 })).toEqual({ extraBranchSlots: 5, paidBranchSlots: 3, clamped: false })
  })

  test("üst sınırda 20'ye çekilir ve clamped bildirir; paid <= extra korunur", () => {
    expect(applyPurchasedBranchSlots({ extra: 18, paid: 18, delta: 5 })).toEqual({
      extraBranchSlots: MAX_EXTRA_BRANCH_SLOTS,
      paidBranchSlots: MAX_EXTRA_BRANCH_SLOTS,
      clamped: true,
    })
    expect(applyPurchasedBranchSlots({ extra: 20, paid: 4, delta: 1 })).toMatchObject({ extraBranchSlots: 20, paidBranchSlots: 5, clamped: true })
    expect(applyPurchasedBranchSlots({ extra: 19, paid: 0, delta: 1 }).clamped).toBe(false)
  })
})

describe("maxPurchasableBranchSlots / effectivePaidBranchSlots (#1087)", () => {
  test("alınabilecek en çok hak 20 - mevcut limit, sıfırın altına inmez", () => {
    expect(maxPurchasableBranchSlots(0)).toBe(MAX_EXTRA_BRANCH_SLOTS)
    expect(maxPurchasableBranchSlots(18)).toBe(2)
    expect(maxPurchasableBranchSlots(25)).toBe(0)
  })

  test("multiBranch kapalıysa tahsil edilen hak 0; açıksa limite çekilmiş ücretli sayı", () => {
    expect(effectivePaidBranchSlots({ addons: [], paidBranchSlots: 3, extraBranchSlots: 3 })).toBe(0)
    expect(effectivePaidBranchSlots({ addons: ["multiBranch"], paidBranchSlots: 3, extraBranchSlots: 3 })).toBe(3)
    expect(effectivePaidBranchSlots({ addons: ["multiBranch"], paidBranchSlots: 5, extraBranchSlots: 2 })).toBe(2)
  })
})

describe("branchPurchaseAvailability (#1087)", () => {
  const ok = { isAccountWorkshop: true, hasPaidPeriod: true, canPurchase: true, maxPurchasable: 5 }
  test("yapısal engeller yetkiden, yetki tavandan önce gelir", () => {
    expect(branchPurchaseAvailability(ok)).toBe("available")
    expect(branchPurchaseAvailability({ ...ok, isAccountWorkshop: false, canPurchase: false })).toBe("notAccount")
    expect(branchPurchaseAvailability({ ...ok, hasPaidPeriod: false, canPurchase: false })).toBe("needsPackage")
    expect(branchPurchaseAvailability({ ...ok, canPurchase: false, maxPurchasable: 0 })).toBe("noPermission")
    expect(branchPurchaseAvailability({ ...ok, maxPurchasable: 0 })).toBe("maxReached")
  })
})

describe("getOrderAddedBranchSlots (#1121)", () => {
  test("işaretsiz / bozuk değer 0 (eski sipariş = yenileme davranışı)", () => {
    expect(getOrderAddedBranchSlots(null)).toBe(0)
    expect(getOrderAddedBranchSlots(undefined)).toBe(0)
    expect(getOrderAddedBranchSlots([{ addedBranchSlots: 2 }])).toBe(0)
    expect(getOrderAddedBranchSlots("addedBranchSlots")).toBe(0)
    expect(getOrderAddedBranchSlots({})).toBe(0)
    expect(getOrderAddedBranchSlots({ addedBranchSlots: 0 })).toBe(0)
    expect(getOrderAddedBranchSlots({ addedBranchSlots: -2 })).toBe(0)
    expect(getOrderAddedBranchSlots({ addedBranchSlots: 1.5 })).toBe(0)
    expect(getOrderAddedBranchSlots({ addedBranchSlots: "3" })).toBe(0)
  })

  test("geçerli adet okunur, tavana çekilir", () => {
    expect(getOrderAddedBranchSlots({ addedBranchSlots: 1 })).toBe(1)
    expect(getOrderAddedBranchSlots({ addedBranchSlots: 25 })).toBe(MAX_EXTRA_BRANCH_SLOTS)
  })
})

describe("evaluateFirstPurchaseBranchSlots (#1121)", () => {
  const base = { isAccountWorkshop: true, periodOpen: false, extraBranchSlots: 0, requested: 0 }

  test("seçim yoksa her durumda geçer", () => {
    expect(evaluateFirstPurchaseBranchSlots(base)).toEqual({ ok: true, added: 0, max: MAX_EXTRA_BRANCH_SLOTS })
    expect(evaluateFirstPurchaseBranchSlots({ ...base, isAccountWorkshop: false })).toEqual({ ok: true, added: 0, max: 0 })
    expect(evaluateFirstPurchaseBranchSlots({ ...base, periodOpen: true })).toEqual({ ok: true, added: 0, max: 0 })
  })

  test("şubeden seçilemez", () => {
    const r = evaluateFirstPurchaseBranchSlots({ ...base, isAccountWorkshop: false, requested: 1 })
    expect(r).toMatchObject({ ok: false, error: "Ek şube hakkı ana şubeden satın alınır." })
  })

  test("açık dönemde seçilemez (Ayarlar → Paketler'den orantılı alınır)", () => {
    const r = evaluateFirstPurchaseBranchSlots({ ...base, periodOpen: true, requested: 2 })
    expect(r).toMatchObject({ ok: false, error: "Ek şube hakkını açık dönemde Ayarlar → Paketler’den satın alın." })
  })

  test("tavan tanımlı hakka göre: tam sınır geçer, aşan reddedilir", () => {
    expect(evaluateFirstPurchaseBranchSlots({ ...base, extraBranchSlots: 17, requested: 3 })).toEqual({ ok: true, added: 3, max: 3 })
    const over = evaluateFirstPurchaseBranchSlots({ ...base, extraBranchSlots: 17, requested: 4 })
    expect(over).toMatchObject({
      ok: false,
      error: `En fazla ${MAX_EXTRA_BRANCH_SLOTS} ek şube hakkı alınabilir; şu an en çok 3 adet ekleyebilirsiniz.`,
    })
  })

  test("max hesabın alabileceği adettir; tavandaki hesapta 0", () => {
    expect(evaluateFirstPurchaseBranchSlots({ ...base, extraBranchSlots: 5 }).max).toBe(15)
    expect(evaluateFirstPurchaseBranchSlots({ ...base, extraBranchSlots: MAX_EXTRA_BRANCH_SLOTS }).max).toBe(0)
    expect(evaluateFirstPurchaseBranchSlots({ ...base, extraBranchSlots: 2, requested: 2 })).toEqual({ ok: true, added: 2, max: 18 })
  })
})
