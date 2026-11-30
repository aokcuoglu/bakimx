import { describe, expect, test } from "bun:test"
import type { AddonOrderKey } from "@/lib/billing/addon-pricing"
import { resolveAddonLanding } from "@/lib/billing/addon-landing"
import { DEFAULT_ADDON_ROW_VIEWS, type AddonRowState, type AddonRowViews } from "@/lib/billing/addon-row-state"

function views(state: AddonRowState, key: keyof AddonRowViews = "vinLookup"): AddonRowViews {
  return { ...DEFAULT_ADDON_ROW_VIEWS, [key]: { state, openFeatures: [] } }
}
const base = { canPurchase: true, hasPendingOrder: false, branchCancelPending: null, addonCancelPending: [] as { key: AddonOrderKey; resumable: boolean }[] }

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
        rowKey: "multiBranch",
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
      rowKey: "multiBranch",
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

describe("VIN / OCR bekleyen iptal notu (#1193)", () => {
  const resumable = [{ key: "vinLookup" as const, resumable: true }]
  const locked = [{ key: "ocrIntake" as const, resumable: false }]

  test("açık ama iptali bekleyen ek özellik sessiz kalmaz; satıra atlama anahtarı verir", () => {
    const r = resolveAddonLanding({ ...base, addonCancelPending: resumable, requested: "vinLookup", views: views("active") })
    expect(r.initialAddon).toBeUndefined()
    expect(r.notice?.reason).toBe("addonCancelPending")
    expect(r.notice?.rowKey).toBe("vinLookup")
    expect(r.notice?.message).toContain("İptali geri al")
  })

  test("geri alınamayan iptal: tarihe kadar yeniden alınamaz, geri alma sözü verilmez", () => {
    const r = resolveAddonLanding({ ...base, addonCancelPending: locked, requested: "ocrIntake", views: views("active", "ocrIntake") })
    expect(r.notice?.reason).toBe("addonCancelLocked")
    expect(r.notice?.rowKey).toBe("ocrIntake")
    expect(r.notice?.message).not.toContain("İptali geri al")
  })

  test("öncelik: yetki ve bekleyen sipariş önce gelir, 'geri al' yetkisiz kullanıcıya vaat edilmez", () => {
    expect(resolveAddonLanding({ ...base, canPurchase: false, addonCancelPending: resumable, requested: "vinLookup", views: views("active") }).notice)
      .toEqual({ reason: "noPermission", message: "Satın alma için yöneticinizle görüşün." })
    expect(resolveAddonLanding({ ...base, hasPendingOrder: true, addonCancelPending: resumable, requested: "vinLookup", views: views("active") }).notice?.reason)
      .toBe("pendingOrder")
  })

  test("bekleyen iptal yoksa ya da başka kalemin iptali varsa sessiz kalır; rowKey yalnız iptal notlarında", () => {
    expect(resolveAddonLanding({ ...base, requested: "vinLookup", views: views("active") })).toEqual({ notice: null })
    expect(resolveAddonLanding({ ...base, addonCancelPending: locked, requested: "vinLookup", views: views("active") })).toEqual({ notice: null })
    expect(resolveAddonLanding({ ...base, requested: "vinLookup", views: views("needsPackage") }).notice?.rowKey).toBeUndefined()
  })
})
