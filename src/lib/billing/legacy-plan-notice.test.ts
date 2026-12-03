import { describe, expect, test } from "bun:test"
import { legacyPlanManageInfo, legacySeatOverflow, legacySeatOverflowMessage } from "./legacy-plan-notice"
import { selectSeatAdjustment } from "./seat-adjustment"

const NOW = new Date("2026-12-03T09:00:00.000Z")
const FUTURE = new Date("2027-03-01T00:00:00.000Z")
const PAST = new Date("2026-11-01T00:00:00.000Z")

describe("legacyPlanManageInfo (#1406)", () => {
  test("dönemi süren premium: canlı kapanacak ek özellikler katalog sırasıyla, şube açma kapanır, 15 → 5 kullanıcı", () => {
    const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: FUTURE, addons: [], now: NOW })
    expect(info).not.toBeNull()
    expect(info!.closingAddons.map((a) => a.key)).toEqual(["vinLookup", "ocrIntake", "multiBranch"])
    expect(info!.branchCreationCloses).toBe(true)
    expect(info!.seats).toEqual({ current: 15, next: 5 })
    expect(info!.periodEnd.getTime()).toBe(FUTURE.getTime())
    const multi = info!.closingAddons.find((a) => a.key === "multiBranch")!
    expect(multi.unit).toBe("extraBranch")
    expect(multi.monthlyPrice).toBe(749)
  })

  test("hesaba tanımlı ek özellikler listelenmez; Çoklu şube tanımlıysa şube açma kapanmaz", () => {
    const info = legacyPlanManageInfo({
      ownedTier: "premium",
      currentPeriodEnd: FUTURE,
      addons: ["vinLookup", "partsCatalog", "multiBranch"],
      now: NOW,
    })
    expect(info!.closingAddons.map((a) => a.key)).toEqual(["ocrIntake"])
    expect(info!.branchCreationCloses).toBe(false)
  })

  test("şaseden parçanın yalnız bir kapısı tanımlıysa satır yine listelenir", () => {
    const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: FUTURE, addons: ["vinLookup"], now: NOW })
    expect(info!.closingAddons.map((a) => a.key)).toContain("vinLookup")
  })

  test("tüm ek özellikler tanımlı: liste boş ama bilgi durumu yine döner", () => {
    const info = legacyPlanManageInfo({
      ownedTier: "premium",
      currentPeriodEnd: FUTURE,
      addons: ["vinLookup", "partsCatalog", "ocrIntake", "eInvoice", "multiBranch"],
      now: NOW,
    })
    expect(info).not.toBeNull()
    expect(info!.closingAddons).toEqual([])
    expect(info!.branchCreationCloses).toBe(false)
  })

  test("dönemsiz, dönemi bitmiş, Servis Paketi, deneme ve eski küçük paketlerde null", () => {
    expect(legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: null, addons: [], now: NOW })).toBeNull()
    expect(legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: undefined, addons: [], now: NOW })).toBeNull()
    expect(legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: PAST, addons: [], now: NOW })).toBeNull()
    expect(legacyPlanManageInfo({ ownedTier: "pro", currentPeriodEnd: FUTURE, addons: [], now: NOW })).toBeNull()
    expect(legacyPlanManageInfo({ ownedTier: null, currentPeriodEnd: FUTURE, addons: [], now: NOW })).toBeNull()
    expect(legacyPlanManageInfo({ ownedTier: "lite", currentPeriodEnd: FUTURE, addons: [], now: NOW })).toBeNull()
    expect(legacyPlanManageInfo({ ownedTier: "starter", currentPeriodEnd: FUTURE, addons: [], now: NOW })).toBeNull()
  })

  test("ek koltuk iki tarafa da eklenir", () => {
    const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: FUTURE, addons: [], extraSeats: 2, now: NOW })
    expect(info!.seats).toEqual({ current: 17, next: 7 })
  })

  test("ISO dizesi dönem sonu kabul edilir", () => {
    const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: FUTURE.toISOString(), addons: [], now: NOW })
    expect(info).not.toBeNull()
    expect(info!.periodEnd).toBeInstanceOf(Date)
    expect(info!.periodEnd.getTime()).toBe(FUTURE.getTime())
  })

  test("e-Fatura ve AI danışmanı (satışta değil) hiçbir zaman listelenmez", () => {
    for (const addons of [[], ["vinLookup", "partsCatalog", "ocrIntake", "multiBranch"]]) {
      const keys = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: FUTURE, addons, now: NOW })!
        .closingAddons.map((a) => a.key)
      expect(keys).not.toContain("eInvoice")
      expect(keys).not.toContain("aiAssistant")
    }
  })
})
