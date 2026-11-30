import { expect, test } from "bun:test"
import { ADDON_SECTION_ID, addonPurchaseHref, addonRowHref, addonRowId, addonSectionHref, purchasableAddonKeyForFeature } from "@/lib/billing/addon-purchase"

test("satın alınabilen kapılar ek özelliğe eşlenir; satılmayanlar eşlenmez", () => {
  expect(purchasableAddonKeyForFeature("vinLookup")).toBe("vinLookup")
  expect(purchasableAddonKeyForFeature("partsCatalog")).toBe("vinLookup")
  expect(purchasableAddonKeyForFeature("ocrIntake")).toBe("ocrIntake")
  expect(purchasableAddonKeyForFeature("multiBranch")).toBe("multiBranch")
  expect(purchasableAddonKeyForFeature("eInvoice")).toBeNull()
  expect(purchasableAddonKeyForFeature("quotes")).toBeNull()
})

test("bağlantı ayarlar sayfasındaki ek özellikler bölümüne iner", () => {
  expect(addonPurchaseHref("ocrIntake")).toBe(`/settings/plans?addon=ocrIntake#${ADDON_SECTION_ID}`)
})

test("bölüm bağlantısı satın alma penceresini açmaz (#1175)", () => {
  expect(addonSectionHref()).toBe(`/settings/plans#${ADDON_SECTION_ID}`)
  expect(addonSectionHref()).not.toContain("addon=")
})

test("ek özellik satırı bağlantısı Paketler sayfasındaki satır kimliğine iner (#1193)", () => {
  expect(addonRowId("multiBranch")).toBe("ayarlar-ek-ozellik-multiBranch")
  expect(addonRowHref("vinLookup")).toBe("/settings/plans#ayarlar-ek-ozellik-vinLookup")
  expect(addonRowHref("ocrIntake")).not.toContain("addon=")
})
