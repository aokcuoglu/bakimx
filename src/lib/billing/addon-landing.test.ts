import { describe, expect, test } from "bun:test"
import { resolveAddonLanding } from "@/lib/billing/addon-landing"
import { DEFAULT_ADDON_ROW_VIEWS, type AddonRowState, type AddonRowViews } from "@/lib/billing/addon-row-state"

function views(state: AddonRowState, key: keyof AddonRowViews = "vinLookup"): AddonRowViews {
  return { ...DEFAULT_ADDON_ROW_VIEWS, [key]: { state, openFeatures: [] } }
}
const base = { canPurchase: true, hasPendingOrder: false, branchCancelPending: null }

test("satın alınabilir ve yetkili: pencere açılır", () => {
  expect(resolveAddonLanding({ ...base, requested: "vinLookup", views: views("purchasable") })).toEqual({ initialAddon: "vinLookup" })
})

test("yetkisiz kullanıcıya pencere açılmaz, neden söylenir", () => {
  const r = resolveAddonLanding({ ...base, canPurchase: false, requested: "vinLookup", views: views("purchasable") })
  expect(r.initialAddon).toBeUndefined()
  expect(r.notice?.message).toBe("Satın alma için yöneticinizle görüşün.")
})

test("ana şube değilse ve paket yoksa nedenleri ayrı", () => {
  expect(resolveAddonLanding({ ...base, requested: "ocrIntake", views: views("notAccount", "ocrIntake") }).notice?.message)
    .toBe("Ek özellikler ana şubeden satın alınır.")
  const needs = resolveAddonLanding({ ...base, requested: "vinLookup", views: views("needsPackage") })
  expect(needs.notice?.reason).toBe("needsPackage")
  expect(needs.notice?.message).toBe("Ek özellik almak için önce Servis Paketi gerekir.")
})

test("bekleyen sipariş varken pencere otomatik açılmaz", () => {
  const r = resolveAddonLanding({ ...base, hasPendingOrder: true, requested: "vinLookup", views: views("purchasable") })
  expect(r.initialAddon).toBeUndefined()
  expect(r.notice?.message).toBe("Bekleyen bir ödeme talebiniz var.")
})

test("denemede açık özellik: bilgi notu, pencere yok", () => {
  const r = resolveAddonLanding({ ...base, requested: "vinLookup", views: views("trial") })
  expect(r.initialAddon).toBeUndefined()
  expect(r.notice?.message).toBe("Denemede bu özellik açık.")
})

test("çoklu şube (satılmayan) reddedilir; geçersiz anahtar ve etkin özellik sessiz", () => {
  const multi = resolveAddonLanding({ ...base, requested: "multiBranch", views: views("contact", "multiBranch") })
  expect(multi.initialAddon).toBeUndefined()
  expect(multi.notice?.reason).toBe("contact")
  expect(resolveAddonLanding({ ...base, requested: "nope", views: views("purchasable") })).toEqual({ notice: null })
  expect(resolveAddonLanding({ ...base, requested: undefined, views: views("purchasable") })).toEqual({ notice: null })
  expect(resolveAddonLanding({ ...base, requested: "vinLookup", views: views("active") })).toEqual({ notice: null })
})

test("açık çoklu şube: ek hak alınabilirse pencere açılır, yoksa neden söylenir (#1087)", () => {
  const open = (addUnits: "purchasable" | "needsPackage" | "notAccount"): AddonRowViews => ({
    ...DEFAULT_ADDON_ROW_VIEWS,
    multiBranch: { state: "active", openFeatures: [], addUnits },
  })
  expect(resolveAddonLanding({ ...base, requested: "multiBranch", views: open("purchasable") })).toEqual({
    initialAddon: "multiBranch",
  })
  expect(
    resolveAddonLanding({ ...base, hasPendingOrder: true, requested: "multiBranch", views: open("purchasable") }).notice?.reason,
  ).toBe("pendingOrder")
  expect(
    resolveAddonLanding({ ...base, canPurchase: false, requested: "multiBranch", views: open("purchasable") }).notice?.reason,
  ).toBe("noPermission")
  expect(resolveAddonLanding({ ...base, requested: "multiBranch", views: open("notAccount") }).notice?.reason).toBe("notAccount")
  expect(resolveAddonLanding({ ...base, requested: "multiBranch", views: open("needsPackage") }).notice?.reason).toBe("needsPackage")
})

describe("bekleyen ek şube iptali: ?addon=multiBranch pencereyi açmaz (#1179)", () => {
  const open: AddonRowViews = {
    ...DEFAULT_ADDON_ROW_VIEWS,
    multiBranch: { state: "active", openFeatures: [], addUnits: "purchasable" },
  }
  const resumable = { resumable: true }
  const locked = { resumable: false }

  test("geri alınabilir iptal: pencere yok, iptali geri alma yolu söylenir", () => {
    expect(resolveAddonLanding({ ...base, branchCancelPending: resumable, requested: "multiBranch", views: open })).toEqual({
      notice: {
        reason: "branchCancelPending",
        message:
          "Dönem sonunda iptal edilecek ek şube hakkınız var. Yeni hak almak için önce aşağıdaki “Çoklu şube” satırından “İptali geri al” ile iptali geri alın.",
      },
    })
  })

  test("geri alınamayan iptal: pencere yok, satırdaki tarihe kadar alınamayacağı söylenir", () => {
    const r = resolveAddonLanding({ ...base, branchCancelPending: locked, requested: "multiBranch", views: open })
    expect(r.initialAddon).toBeUndefined()
    expect(r.notice).toEqual({
      reason: "branchCancelLocked",
      message: "Ek şube hakkı iptaliniz aşağıdaki “Çoklu şube” satırında yazan tarihte uygulanacak; o tarihe kadar yeni hak alınamaz, sonrasında buradan yeniden alabilirsiniz.",
    })
  })

  test("öncelik: bekleyen sipariş, yetki ve ana şube nedenleri iptal notundan önce gelir", () => {
    expect(
      resolveAddonLanding({ ...base, hasPendingOrder: true, branchCancelPending: resumable, requested: "multiBranch", views: open })
        .notice?.reason,
    ).toBe("pendingOrder")
    expect(
      resolveAddonLanding({ ...base, canPurchase: false, branchCancelPending: resumable, requested: "multiBranch", views: open })
        .notice?.reason,
    ).toBe("noPermission")
    const notAccount: AddonRowViews = {
      ...DEFAULT_ADDON_ROW_VIEWS,
      multiBranch: { state: "active", openFeatures: [], addUnits: "notAccount" },
    }
    expect(
      resolveAddonLanding({ ...base, branchCancelPending: resumable, requested: "multiBranch", views: notAccount }).notice?.reason,
    ).toBe("notAccount")
  })

  test("hesap lisansı kalemleri şube iptalinden etkilenmez", () => {
    expect(resolveAddonLanding({ ...base, branchCancelPending: resumable, requested: "vinLookup", views: views("purchasable") })).toEqual({
      initialAddon: "vinLookup",
    })
    expect(resolveAddonLanding({ ...base, branchCancelPending: locked, requested: "vinLookup", views: views("active") })).toEqual({
      notice: null,
    })
  })
})
