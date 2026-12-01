import { serializeAddonCancellations } from "./addon-cancellation"
import { describe, expect, test } from "bun:test"
import {
  applyPurchasedBranchSlots,
  branchPurchaseAvailability,
  BranchSlotsExhaustedError,
  branchRowActions,
  buildBranchSlotCancelView,
  currentPaidBranchSlots,
  effectivePaidBranchSlots,
  evaluateBranchSlotCancelEligibility,
  maxCancellableBranchSlots,
  branchSlotCountLabel,
  slotCancelAfterClose,
  maxPurchasableBranchSlots,
  pendingBranchSlotCancellation,
  pendingBranchSlotCancelNotice,
  planBranchSlotCancellation,
  renewedPaidBranchSlots,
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
  expect(e.message).toBe("Şube hakkınız doldu (2 / 2). Yeni şube için ek şube hakkı gerekir.")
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
    expect(effectivePaidBranchSlots({ addons: [], paidBranchSlots: 3, extraBranchSlots: 3, addonCancellations: null })).toBe(0)
    expect(effectivePaidBranchSlots({ addons: ["multiBranch"], paidBranchSlots: 3, extraBranchSlots: 3, addonCancellations: null })).toBe(3)
    expect(effectivePaidBranchSlots({ addons: ["multiBranch"], paidBranchSlots: 5, extraBranchSlots: 2, addonCancellations: null })).toBe(2)
  })
})

describe("branchPurchaseAvailability (#1087)", () => {
  const ok = { isAccountWorkshop: true, hasPaidPeriod: true, canPurchase: true, maxPurchasable: 5, pendingCancel: 0, pendingCancelApplying: false }
  test("yapısal engeller yetkiden, yetki tavandan önce gelir", () => {
    expect(branchPurchaseAvailability(ok)).toBe("available")
    expect(branchPurchaseAvailability({ ...ok, isAccountWorkshop: false, canPurchase: false })).toBe("notAccount")
    expect(branchPurchaseAvailability({ ...ok, hasPaidPeriod: false, canPurchase: false })).toBe("needsPackage")
    expect(branchPurchaseAvailability({ ...ok, canPurchase: false, maxPurchasable: 0 })).toBe("noPermission")
    expect(branchPurchaseAvailability({ ...ok, maxPurchasable: 0 })).toBe("maxReached")
  })

  test("bekleyen ek şube iptali varken satın alma önerilmez (#1175)", () => {
    expect(branchPurchaseAvailability({ ...ok, pendingCancel: 1 })).toBe("cancelPending")
    // Tavan da doluysa neden yine bekleyen iptaldir: yol Ayarlar → Paketler.
    expect(branchPurchaseAvailability({ ...ok, pendingCancel: 1, maxPurchasable: 0 })).toBe("cancelPending")
    // Yapısal engeller ve yetki önce gelir.
    expect(branchPurchaseAvailability({ ...ok, pendingCancel: 1, isAccountWorkshop: false })).toBe("notAccount")
    expect(branchPurchaseAvailability({ ...ok, pendingCancel: 1, hasPaidPeriod: false })).toBe("needsPackage")
    expect(branchPurchaseAvailability({ ...ok, pendingCancel: 1, canPurchase: false })).toBe("noPermission")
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

// ── #1122: ek şube hakkı dönem sonu iptali ──────────────────────────────────

const now = new Date("2026-03-01T09:00:00Z")
const periodEnd = new Date("2026-03-20T00:00:00Z")
const cancelJson = (quantity: number, effectiveAt = periodEnd) =>
  serializeAddonCancellations([{ key: "multiBranch", quantity, effectiveAt, requestedAt: now, requestedByUserId: "u1" }])
const slotsRow = (over: Partial<{ paid: number; extra: number; cancel: unknown }> = {}) => ({
  addons: ["multiBranch"],
  paidBranchSlots: over.paid ?? 3,
  extraBranchSlots: over.extra ?? 3,
  addonCancellations: over.cancel ?? null,
})

describe("currentPaidBranchSlots / pendingBranchSlotCancellation / effectivePaidBranchSlots (#1122)", () => {
  test("currentPaid iptal girdisinden bağımsızdır; özellik kapalıysa 0", () => {
    expect(currentPaidBranchSlots(slotsRow({ cancel: cancelJson(2) }))).toBe(3)
    expect(currentPaidBranchSlots({ ...slotsRow(), addons: [] })).toBe(0)
  })

  test("bekleyen adet ücretli hakka çekilir: admin ücretliyi düşürdüyse girdi küçülür", () => {
    expect(pendingBranchSlotCancellation(slotsRow({ cancel: cancelJson(2) }))).toBe(2)
    expect(pendingBranchSlotCancellation(slotsRow({ paid: 1, extra: 3, cancel: cancelJson(2) }))).toBe(1)
    expect(pendingBranchSlotCancellation(slotsRow({ paid: 0, cancel: cancelJson(2) }))).toBe(0)
    expect(pendingBranchSlotCancellation(slotsRow())).toBe(0)
  })

  test("yenileme ücretli hak eksi bekleyen iptaldir", () => {
    expect(effectivePaidBranchSlots(slotsRow({ cancel: cancelJson(2) }))).toBe(1)
    expect(effectivePaidBranchSlots(slotsRow({ cancel: cancelJson(3) }))).toBe(0)
  })
})

describe("evaluateBranchSlots bekleyen iptal (#1122)", () => {
  test("limit bekleyen iptal kadar düşer; kullanım doluysa yeni şube açılmaz", () => {
    const base = { extraBranchSlots: 3, isTrialing: false, pendingCancelledSlots: 2 }
    expect(evaluateBranchSlots({ ...base, customerWorkshopCount: 2 })).toEqual({ used: 1, limit: 1, remaining: 0, canCreate: false })
    expect(evaluateBranchSlots({ ...base, customerWorkshopCount: 1 }).canCreate).toBe(true)
  })

  test("deneme tabanının altına inmez", () => {
    const s = evaluateBranchSlots({ customerWorkshopCount: 1, extraBranchSlots: 1, isTrialing: true, pendingCancelledSlots: 1 })
    expect(s.limit).toBe(TRIAL_BRANCH_SLOTS)
  })
})

describe("maxCancellableBranchSlots (#1122)", () => {
  test("kullanılan hak önce tanımlı (ücretsiz) haklardan sayılır: 2 ücretli + 1 tanımlı + 1 kullanım → 2", () => {
    expect(maxCancellableBranchSlots({ paid: 2, extraBranchSlots: 3, used: 1 })).toBe(2)
  })
  test("kullanım tanımlı hakkı aşınca ücretli hak kullanımda sayılır", () => {
    expect(maxCancellableBranchSlots({ paid: 2, extraBranchSlots: 3, used: 2 })).toBe(1)
    expect(maxCancellableBranchSlots({ paid: 2, extraBranchSlots: 3, used: 3 })).toBe(0)
    expect(maxCancellableBranchSlots({ paid: 2, extraBranchSlots: 2, used: 5 })).toBe(0)
  })
  test("ücretli hak tavandır", () => {
    expect(maxCancellableBranchSlots({ paid: 1, extraBranchSlots: 5, used: 0 })).toBe(1)
  })
})

describe("planBranchSlotCancellation (#1122)", () => {
  const input = { quantity: 2, extraBranchSlots: 4, paidBranchSlots: 3, addons: ["multiBranch"], used: 0 }
  test("limit ve ücretli hak birlikte düşer; tanımlı hak (limit - ücretli) değişmez", () => {
    expect(planBranchSlotCancellation(input)).toEqual({ applied: 2, extraBranchSlots: 2, paidBranchSlots: 1 })
  })
  test("ücretli hak düşürülmüşse adet küçülür", () => {
    expect(planBranchSlotCancellation({ ...input, paidBranchSlots: 1 })).toMatchObject({ applied: 1, extraBranchSlots: 3, paidBranchSlots: 0 })
  })
  test("kullanım limiti aşacaksa adet kullanıma göre kırpılır", () => {
    expect(planBranchSlotCancellation({ ...input, used: 3 })).toMatchObject({ applied: 1, extraBranchSlots: 3, paidBranchSlots: 2 })
    expect(planBranchSlotCancellation({ ...input, used: 4 })).toMatchObject({ applied: 0, extraBranchSlots: 4, paidBranchSlots: 3 })
  })
})

describe("renewedPaidBranchSlots (#1122)", () => {
  test("bekleyen iptal varken yenileme kalemi (ücretli − Q) paidBranchSlots'u düşürmez", () => {
    expect(
      renewedPaidBranchSlots({ paidQuantity: 1, extraBranchSlots: 3, paidBranchSlots: 3, addonCancellations: cancelJson(2) }),
    ).toBe(3)
  })
  test("iptal yoksa kalem adedi; limiti aşmaz", () => {
    expect(renewedPaidBranchSlots({ paidQuantity: 2, extraBranchSlots: 3, paidBranchSlots: 3, addonCancellations: null })).toBe(2)
    expect(renewedPaidBranchSlots({ paidQuantity: 5, extraBranchSlots: 3, paidBranchSlots: 3, addonCancellations: null })).toBe(3)
  })
})

describe("evaluateBranchSlotCancelEligibility (#1122)", () => {
  const ok = {
    isAccountWorkshop: true,
    subscriptionStatus: "active",
    currentPeriodEnd: periodEnd,
    now,
    quantity: 1,
    addons: ["multiBranch"],
    extraBranchSlots: 3,
    paidBranchSlots: 2,
    used: 1,
    hasPendingOrder: false,
    existing: null as unknown,
  }
  const reason = (over: Partial<typeof ok>) => {
    const r = evaluateBranchSlotCancelEligibility({ ...ok, ...over })
    return r.ok ? "ok" : r.reason
  }

  test("uygun istek dönem sonunda uygulanır", () => {
    expect(evaluateBranchSlotCancelEligibility(ok)).toEqual({ ok: true, quantity: 1, effectiveAt: periodEnd })
  })
  test("her red nedeni", () => {
    expect(reason({ isAccountWorkshop: false })).toBe("not_account")
    expect(reason({ subscriptionStatus: "trialing" })).toBe("no_open_period")
    expect(reason({ currentPeriodEnd: new Date(now.getTime() - 1) })).toBe("no_open_period")
    expect(reason({ existing: cancelJson(1) })).toBe("already_cancelled")
    expect(reason({ paidBranchSlots: 0 })).toBe("not_paid")
    expect(reason({ addons: [] })).toBe("not_paid")
    expect(reason({ used: 3 })).toBe("in_use")
    expect(reason({ quantity: 3 })).toBe("over_max")
    expect(reason({ hasPendingOrder: true })).toBe("pending_order")
  })
  test("üst sınır hatası sınırı söyler", () => {
    const r = evaluateBranchSlotCancelEligibility({ ...ok, quantity: 5 })
    expect(!r.ok && r.error).toContain("En fazla 2")
  })
  test("bekleyen iptal varken ikinci istek kullanımdan önce already_cancelled döner", () => {
    expect(reason({ existing: cancelJson(1), used: 3 })).toBe("already_cancelled")
  })
})

describe("buildBranchSlotCancelView (#1122)", () => {
  const base = {
    subscriptionStatus: "active",
    currentPeriodEnd: periodEnd,
    addons: ["multiBranch"],
    addonCancellations: null as unknown,
    extraBranchSlots: 3,
    paidBranchSlots: 2,
    usedBranchSlots: 1,
    now,
  }
  test("iptal edilebilir adet; kullanımdaysa 0", () => {
    expect(buildBranchSlotCancelView(base)).toEqual({ cancellable: 2, pending: null })
    expect(buildBranchSlotCancelView({ ...base, usedBranchSlots: 3 })).toEqual({ cancellable: 0, pending: null })
  })
  test("bekleyen iptal: adet ücretli hakka çekilir, geri alınabilir", () => {
    const v = buildBranchSlotCancelView({ ...base, addonCancellations: cancelJson(5) })
    expect(v.cancellable).toBe(0)
    expect(v.pending).toEqual({ quantity: 2, effectiveAt: periodEnd, resumable: true })
  })
})

describe("branchRowActions (#1122)", () => {
  const base = {
    rowActive: true,
    addUnitsPurchasable: true,
    canPurchaseHandler: true,
    canCancelHandler: true,
    maxPurchasable: 5,
    cancellable: 2,
    hasPendingCancel: false,
  }
  test("ikisi de görünür", () => {
    expect(branchRowActions(base)).toEqual({ add: true, cancel: true })
  })
  test("20 hak tavanında yalnız ekleme gizlenir, iptal kalır", () => {
    expect(branchRowActions({ ...base, maxPurchasable: 0 })).toEqual({ add: false, cancel: true })
  })
  test("iptal edilebilir hak yoksa iptal gizli; bekleyen iptal varken ikisi de gizli", () => {
    expect(branchRowActions({ ...base, cancellable: 0 })).toEqual({ add: true, cancel: false })
    expect(branchRowActions({ ...base, hasPendingCancel: true })).toEqual({ add: false, cancel: false })
  })
})

describe("pendingBranchSlotCancelNotice (#1175)", () => {
  const base = {
    isAccountWorkshop: true,
    addons: ["multiBranch"],
    extraBranchSlots: 3,
    paidBranchSlots: 3,
    addonCancellations: cancelJson(2) as unknown,
    currentPeriodEnd: periodEnd,
    now,
  }

  test("bekleyen girdi yoksa ya da ek şube özelliği kapalıysa null", () => {
    expect(pendingBranchSlotCancelNotice({ ...base, addonCancellations: null })).toBeNull()
    expect(pendingBranchSlotCancelNotice({ ...base, addons: [] })).toBeNull()
  })

  test("adet ücretli hakka çekilir; dönem sonu girdiyle aynıysa geri alınabilir", () => {
    expect(pendingBranchSlotCancelNotice(base)).toEqual({ quantity: 2, effectiveAt: periodEnd, resumable: true, applying: false })
    expect(pendingBranchSlotCancelNotice({ ...base, paidBranchSlots: 1, addonCancellations: cancelJson(3) })).toEqual({
      quantity: 1,
      effectiveAt: periodEnd,
      resumable: true,
      applying: false,
    })
  })

  test("dönem uzadıysa ya da şubedeyse geri alınamaz", () => {
    const extended = new Date(periodEnd.getTime() + 30 * 86_400_000)
    expect(pendingBranchSlotCancelNotice({ ...base, currentPeriodEnd: extended })?.resumable).toBe(false)
    expect(pendingBranchSlotCancelNotice({ ...base, isAccountWorkshop: false })?.resumable).toBe(false)
  })

  test("vadesi geçmiş ama uygulanmamış girdi gizlenmez (kapı onu hâlâ düşer); uygulanıyor, geri alınamaz", () => {
    const past = new Date(now.getTime() - 86_400_000)
    expect(pendingBranchSlotCancelNotice({ ...base, addonCancellations: cancelJson(2, past), currentPeriodEnd: past })).toEqual({
      quantity: 2,
      effectiveAt: past,
      resumable: false,
      applying: true,
    })
    // Tam vade anı da uygulanıyor sayılır (effectiveAt <= now).
    expect(
      pendingBranchSlotCancelNotice({ ...base, addonCancellations: cancelJson(2, now), currentPeriodEnd: now })?.applying,
    ).toBe(true)
  })
})

describe("BranchSlotsExhaustedError bekleyen iptal (#1175)", () => {
  test("geri alınabilir iptal: ayrı kod ve iptali geri alma yolu (sihirbazda yerinde, #1180)", () => {
    const e = new BranchSlotsExhaustedError(1, 1, { quantity: 2, effectiveAt: periodEnd, resumable: true, applying: false })
    expect(e.code).toBe("branch_slots_cancel_pending")
    expect(e.resumable).toBe(true)
    expect(e.message).toContain("(1 / 3)")
    expect(e.message).toBe(
      "Şube hakkınız doldu (1 / 3). Dönem sonunda iptal edilecek ek şube hakkınız var; yeni şube için iptali geri alın.",
    )
    // Sihirbaz iptali yerinde geri alır (#1180); 409 metni başka sayfaya göndermez.
    expect(e.message).not.toContain("Paketler")
    expect(e.message).not.toContain("ek şube hakkı gerekir")
  })

  test("geri alınamaz iptal: aynı kod, yeni hak alınamayacağını söyler", () => {
    const e = new BranchSlotsExhaustedError(1, 1, { quantity: 2, effectiveAt: periodEnd, resumable: false, applying: false })
    expect(e.code).toBe("branch_slots_cancel_pending")
    expect(e.resumable).toBe(false)
    expect(e.message).toContain("yeni hak alınamaz")
    expect(e.message).not.toContain("geri alın")
  })

  test("uygulanmakta olan iptal: birkaç dakika sonra yeniden denemesi söylenir", () => {
    const e = new BranchSlotsExhaustedError(1, 1, { quantity: 2, effectiveAt: now, resumable: false, applying: true })
    expect(e.code).toBe("branch_slots_cancel_pending")
    expect(e.resumable).toBe(false)
    expect(e.message).toBe("Şube hakkınız doldu (1 / 3). Ek şube hakkı iptaliniz uygulanıyor; birkaç dakika sonra tekrar deneyin.")
  })

  test("bildirim null ise eski kod ve metin", () => {
    const e = new BranchSlotsExhaustedError(2, 2, null)
    expect(e.code).toBe("branch_slots_exhausted")
    expect(e.resumable).toBe(false)
    expect(e.message).toBe("Şube hakkınız doldu (2 / 2). Yeni şube için ek şube hakkı gerekir.")
  })
})

describe("şube hakkı sayımı tek kuraldan (#1193)", () => {
  test("payda = limit + dönem sonunda kapanacak haklar", () => {
    expect(branchSlotCountLabel({ used: 1, limit: 1, pendingCancel: 1 })).toBe("Kullanılan: 1 / 2 şube hakkı")
    expect(branchSlotCountLabel({ used: 0, limit: 3, pendingCancel: 0 })).toBe("Kullanılan: 0 / 3 şube hakkı")
  })

  test("409 iletisi Paketler başlığıyla aynı payda", () => {
    // Limit evaluateBranchSlots'tan iptali bekleyenler düşülmüş gelir (2 hak, 1'i kapanıyor → limit 1).
    const e = new BranchSlotsExhaustedError(1, 1, { quantity: 1, effectiveAt: periodEnd, resumable: true, applying: false })
    expect(e.message).toContain("(1 / 2)")
    expect(e.message).not.toContain("(1/1)")
  })
})

describe("branchPurchaseAvailability: iptal uygulanıyor (#1193)", () => {
  const ok = { isAccountWorkshop: true, hasPaidPeriod: true, canPurchase: true, maxPurchasable: 5, pendingCancel: 1, pendingCancelApplying: false }
  test("vade geçip dönem bittiyse needsPackage değil cancelPending", () => {
    expect(branchPurchaseAvailability({ ...ok, hasPaidPeriod: false })).toBe("needsPackage")
    expect(branchPurchaseAvailability({ ...ok, hasPaidPeriod: false, pendingCancelApplying: true })).toBe("cancelPending")
    expect(branchPurchaseAvailability({ ...ok, hasPaidPeriod: false, canPurchase: false, pendingCancelApplying: true })).toBe("cancelPending")
  })
  test("ana şube nedeni yine önce gelir; bekleyen iptal yoksa uygulanıyor işareti etkisiz", () => {
    expect(branchPurchaseAvailability({ ...ok, isAccountWorkshop: false, pendingCancelApplying: true })).toBe("notAccount")
    expect(branchPurchaseAvailability({ ...ok, pendingCancel: 0, hasPaidPeriod: false, pendingCancelApplying: true })).toBe("needsPackage")
  })
})

describe("BranchSlotsExhaustedError şube oturumunda payda (#1193)", () => {
  test("bildirim null kalır (eski kod), payda yine limit + kapanacak", () => {
    const e = new BranchSlotsExhaustedError(1, 1, null, 1)
    expect(e.code).toBe("branch_slots_exhausted")
    expect(e.resumable).toBe(false)
    expect(e.message).toBe("Şube hakkınız doldu (1 / 2). Yeni şube için ek şube hakkı gerekir.")
  })
})

describe("slotCancelAfterClose (#1193)", () => {
  const open = new Date("2026-12-24T00:00:00Z")
  const base = {
    hasClosableBranches: true,
    canPurchase: true,
    isAccountWorkshop: true,
    subscriptionStatus: "active",
    currentPeriodEnd: open,
    now: new Date("2026-11-24T00:00:00Z"),
    addons: ["multiBranch"],
    extraBranchSlots: 2,
    paidBranchSlots: 2,
    used: 2,
    hasPendingOrder: false,
    existing: [],
  }
  test("kapatma kullanımı bir azaltır: bugün in_use olan hesapta kapatma sonrası iptal mümkün", () => {
    expect(slotCancelAfterClose({ ...base, used: 2 })).toBe(true)
    expect(slotCancelAfterClose({ ...base, used: 1 })).toBe(true)
  })
  test("kullanım 0 ise de mümkün (negatife düşmez); ücretli hak yoksa değil", () => {
    expect(slotCancelAfterClose({ ...base, used: 0 })).toBe(true)
    expect(slotCancelAfterClose({ ...base, addons: [], paidBranchSlots: 0 })).toBe(false)
    expect(slotCancelAfterClose({ ...base, paidBranchSlots: 0 })).toBe(false)
  })
  test("kullanılan hak ücretli hakkı karşılıyorsa kapatma sonrası da mümkün değil", () => {
    // 2 hak, 2 ücretli, 3 kullanım: kapatınca 2 kullanım → hâlâ hepsi kullanımda.
    expect(slotCancelAfterClose({ ...base, used: 3 })).toBe(false)
  })
  test("bekleyen sipariş ya da mevcut iptal varsa değil", () => {
    expect(slotCancelAfterClose({ ...base, hasPendingOrder: true })).toBe(false)
    expect(slotCancelAfterClose({ ...base, existing: [{ key: "multiBranch", effectiveAt: open.toISOString(), requestedAt: base.now.toISOString(), quantity: 1 }] })).toBe(false)
  })
  test("kapatılabilir şube yok, satın alma yetkisi yok, şube oturumu ya da dönem kapalı → değil", () => {
    expect(slotCancelAfterClose({ ...base, hasClosableBranches: false })).toBe(false)
    expect(slotCancelAfterClose({ ...base, canPurchase: false })).toBe(false)
    expect(slotCancelAfterClose({ ...base, isAccountWorkshop: false })).toBe(false)
    expect(slotCancelAfterClose({ ...base, currentPeriodEnd: new Date("2026-10-01T00:00:00Z") })).toBe(false)
  })
})
