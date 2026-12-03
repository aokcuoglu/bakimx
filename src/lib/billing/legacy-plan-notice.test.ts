import { describe, expect, test } from "bun:test"
import { legacyPlanManageInfo, legacySeatOverflow, legacySeatOverflowOutcomeLine, legacySeatOverflowUsageLine } from "./legacy-plan-notice"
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

describe("legacySeatOverflow (#1432)", () => {
  test("aşım yok ve tam sınırda: null", () => {
    expect(legacySeatOverflow({ activeUsers: 2, pendingInvites: 1, limit: 5 })).toBeNull()
    expect(legacySeatOverflow({ activeUsers: 3, pendingInvites: 2, limit: 5 })).toBeNull()
    expect(legacySeatOverflow({ activeUsers: 5, pendingInvites: 0, limit: 5 })).toBeNull()
  })

  test("yalnız kullanıcılar aşıyor", () => {
    expect(legacySeatOverflow({ activeUsers: 8, pendingInvites: 0, limit: 5 })).toEqual({
      used: 8, limit: 5, deactivatedUsers: 3, revokedInvites: 0,
    })
  })

  test("yalnız davetler aşıyor (4 kullanıcı + 3 davet, sınır 5)", () => {
    expect(legacySeatOverflow({ activeUsers: 4, pendingInvites: 3, limit: 5 })).toEqual({
      used: 7, limit: 5, deactivatedUsers: 0, revokedInvites: 2,
    })
  })

  test("ikisi birden", () => {
    expect(legacySeatOverflow({ activeUsers: 7, pendingInvites: 2, limit: 5 })).toEqual({
      used: 9, limit: 5, deactivatedUsers: 2, revokedInvites: 2,
    })
  })

  test("negatif ve sıfır girdi güvenli", () => {
    expect(legacySeatOverflow({ activeUsers: 0, pendingInvites: 0, limit: 5 })).toBeNull()
    expect(legacySeatOverflow({ activeUsers: -3, pendingInvites: -1, limit: 5 })).toBeNull()
    expect(legacySeatOverflow({ activeUsers: 2, pendingInvites: 0, limit: -4 })).toEqual({
      used: 2, limit: 0, deactivatedUsers: 2, revokedInvites: 0,
    })
  })

  test("selectSeatAdjustment ile aynı sayıları verir (kullanıcı 0..8 x davet 0..4, sınır 5 ve 7)", () => {
    const at = new Date("2026-01-01T00:00:00.000Z").getTime()
    for (const limit of [5, 7]) {
      for (let a = 0; a <= 8; a++) {
        for (let p = 0; p <= 4; p++) {
          const users = Array.from({ length: a }, (_, i) => ({
            id: `u${i}`, role: i === 0 ? "owner" : "staff", createdAt: new Date(at + i), technicianId: null,
          }))
          const invites = Array.from({ length: p }, (_, i) => ({ id: `i${i}`, createdAt: new Date(at + i) }))
          const real = selectSeatAdjustment(users, invites, limit)
          const o = legacySeatOverflow({ activeUsers: a, pendingInvites: p, limit })
          expect(o?.deactivatedUsers ?? 0).toBe(real.deactivatedUserIds.length)
          expect(o?.revokedInvites ?? 0).toBe(real.revokedInviteIds.length)
        }
      }
    }
  })

  test("metin: kullanım satırı ve sonuç satırı, sıfır olan parça yazılmaz", () => {
    const keep = "Satın alma sırasında önce en eski hesap sahibi, sonra en eski kullanıcılar açık kalır."
    expect(legacySeatOverflowUsageLine({ used: 8, limit: 5, deactivatedUsers: 3, revokedInvites: 0 })).toBe(
      "Şu an 8 kullanıcı hakkı kullanılıyor (aktif kullanıcılar ve bekleyen davetler). Servis Paketi 5 kullanıcıyla gelir.",
    )
    expect(legacySeatOverflowOutcomeLine({ used: 8, limit: 5, deactivatedUsers: 3, revokedInvites: 0 })).toBe(`${keep} 3 kullanıcı pasifleşir.`)
    expect(legacySeatOverflowOutcomeLine({ used: 7, limit: 5, deactivatedUsers: 0, revokedInvites: 2 })).toBe(`${keep} En yeni 2 bekleyen davet iptal edilir.`)
    expect(legacySeatOverflowOutcomeLine({ used: 9, limit: 5, deactivatedUsers: 2, revokedInvites: 2 })).toBe(
      `${keep} 2 kullanıcı pasifleşir, en yeni 2 bekleyen davet iptal edilir.`,
    )
  })
})
