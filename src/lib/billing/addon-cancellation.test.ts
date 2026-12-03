import { describe, expect, test } from "bun:test"
import {
  addonResumeDescription,
  addonResumeTarget,
  ADDON_CANCEL_ERRORS,
  ADDON_CANCELLATION_KEYS,
  EMPTY_ADDON_CANCEL_STATE,
  buildAddonCancelState,
  evaluateAddonCancelEligibility,
  evaluateAddonResumeEligibility,
  hasDueCancellation,
  parseAddonCancellations,
  pendingCancelledKeys,
  planDueCancellations,
  serializeAddonCancellations,
  type AddonCancelState,
  type AddonCancellationEntry,
} from "@/lib/billing/addon-cancellation"
import { ADDON_ORDER_KEYS, addonFeaturesFor } from "@/lib/billing/addon-pricing"

const now = new Date("2026-03-01T09:00:00Z")
const day = 86_400_000
const inDays = (n: number) => new Date(now.getTime() + n * day)
const periodEnd = inDays(20)

const paidVinOcr = {
  paidAddons: ["vinLookup", "ocrIntake"],
  addons: [...addonFeaturesFor(["vinLookup", "ocrIntake"])],
}

function entry(key: AddonCancellationEntry["key"], effectiveAt: Date = periodEnd): AddonCancellationEntry {
  return { key, quantity: 1, effectiveAt, requestedAt: now, requestedByUserId: "u1" }
}
const json = (...entries: AddonCancellationEntry[]) => serializeAddonCancellations(entries)

describe("iptal kaydı (Json) okuma/yazma", () => {
  test("iptal edilebilir anahtar kümesi ek özellik sipariş anahtarlarıyla aynı", () => {
    expect([...ADDON_CANCELLATION_KEYS].sort()).toEqual([...ADDON_ORDER_KEYS].sort())
  })

  test("serialize → parse gidiş-dönüşü kayıpsız", () => {
    const entries = [entry("vinLookup"), entry("ocrIntake", inDays(3))]
    expect(parseAddonCancellations(json(...entries))).toEqual(entries)
  })

  test("bozuk girdi düşer, aynı anahtarın ilk girdisi kalır, adet varsayılanı 1", () => {
    const parsed = parseAddonCancellations([
      { key: "vinLookup", effectiveAt: periodEnd.toISOString(), requestedAt: now.toISOString() },
      { key: "vinLookup", quantity: 1, effectiveAt: inDays(99).toISOString(), requestedAt: now.toISOString() },
      { key: "bogus", effectiveAt: periodEnd.toISOString(), requestedAt: now.toISOString() },
      { key: "ocrIntake", effectiveAt: "not-a-date", requestedAt: now.toISOString() },
      { key: "ocrIntake", quantity: 0, effectiveAt: periodEnd.toISOString(), requestedAt: now.toISOString() },
      null,
      "x",
    ])
    expect(parsed).toEqual([{ ...entry("vinLookup"), requestedByUserId: null }])
    expect(parseAddonCancellations(null)).toEqual([])
    expect(parseAddonCancellations({ key: "vinLookup" })).toEqual([])
  })

  test("pendingCancelledKeys bekleyen anahtarları verir", () => {
    expect(pendingCancelledKeys(json(entry("ocrIntake")))).toEqual(["ocrIntake"])
    expect(pendingCancelledKeys(null)).toEqual([])
  })
})

describe("dönem sonunda iptal uygunluğu", () => {
  const base = {
    isAccountWorkshop: true,
    subscriptionStatus: "active",
    currentPeriodEnd: periodEnd,
    now,
    key: "vinLookup",
    ...paidVinOcr,
    hasPendingOrder: false,
    existing: null,
  }

  test("ücretli ve açık dönemde iptal dönem sonuna (currentPeriodEnd) yazılır", () => {
    expect(evaluateAddonCancelEligibility(base)).toEqual({ ok: true, key: "vinLookup", effectiveAt: periodEnd })
  })

  test("her kapı kendi nedenini ve Türkçe iletisini döndürür", () => {
    const reason = (over: Partial<typeof base>) => {
      const r = evaluateAddonCancelEligibility({ ...base, ...over })
      return r.ok ? "ok" : r.reason
    }
    expect(reason({ isAccountWorkshop: false })).toBe("not_account")
    expect(reason({ key: "multiBranch" })).toBe("unsupported_key")
    expect(reason({ key: "bogus" })).toBe("unsupported_key")
    expect(reason({ subscriptionStatus: "expired" })).toBe("no_open_period")
    expect(reason({ currentPeriodEnd: null })).toBe("no_open_period")
    expect(reason({ currentPeriodEnd: inDays(-1) })).toBe("no_open_period")
    expect(reason({ paidAddons: [] })).toBe("not_paid")
    expect(reason({ addons: [] })).toBe("not_paid")
    expect(reason({ existing: json(entry("vinLookup")) })).toBe("already_cancelled")
    expect(reason({ existing: json(entry("ocrIntake")) })).toBe("ok")
    expect(reason({ hasPendingOrder: true })).toBe("pending_order")

    const pending = evaluateAddonCancelEligibility({ ...base, hasPendingOrder: true })
    expect(pending.ok ? "" : pending.error).toBe("Bekleyen bir ödemeniz varken ek özellik iptal edilemez.")
    const granted = evaluateAddonCancelEligibility({ ...base, paidAddons: [] })
    expect(granted.ok ? "" : granted.error).toBe("Bu ek özellik hesabınıza tanımlı; iptal için destek ekibiyle görüşün.")
    const branch = evaluateAddonCancelEligibility({ ...base, isAccountWorkshop: false })
    expect(branch.ok ? "" : branch.error).toBe("Ek özellikler ana şubeden yönetilir.")
    const twice = evaluateAddonCancelEligibility({ ...base, existing: json(entry("vinLookup")) })
    expect(twice.ok ? "" : twice.error).toContain("zaten dönem sonunda iptal edilecek")
  })
})

describe("iptali geri alma uygunluğu", () => {
  const base = {
    isAccountWorkshop: true,
    currentPeriodEnd: periodEnd,
    now,
    key: "vinLookup",
    hasPendingOrder: false,
    existing: json(entry("vinLookup")),
  }

  test("iptalin bağlı olduğu dönem sürerken geri alınabilir", () => {
    const r = evaluateAddonResumeEligibility(base)
    expect(r.ok && r.entry.key).toBe("vinLookup")
  })

  test("dönem iptal girdisinden sonra uzadıysa (yenileme bu özellik olmadan ödendi) geri alınamaz", () => {
    const r = evaluateAddonResumeEligibility({ ...base, currentPeriodEnd: inDays(50) })
    expect(r.ok ? "" : r.error).toBe(ADDON_CANCEL_ERRORS.period_extended)
    expect(r.ok ? "" : r.error).toBe(
      "Dönem uzatıldığı için iptal geri alınamaz; ek özellik kapandıktan sonra yeniden satın alabilirsiniz.",
    )
  })

  test("bekleyen sipariş, vadesi geçmiş iptal, şube ve olmayan iptal reddedilir", () => {
    const reason = (over: Partial<typeof base>) => {
      const r = evaluateAddonResumeEligibility({ ...base, ...over })
      return r.ok ? "ok" : r.reason
    }
    expect(reason({ hasPendingOrder: true })).toBe("pending_order")
    expect(reason({ now: inDays(21) })).toBe("already_effective")
    expect(reason({ isAccountWorkshop: false })).toBe("not_account")
    expect(reason({ existing: null })).toBe("not_cancelled")
    expect(reason({ key: "ocrIntake" })).toBe("not_cancelled")
  })
})

describe("vadesi gelmiş iptallerin etkisi", () => {
  test("vadesi gelen anahtar paidAddons'tan ve özellikleriyle düşer; vadesi gelmeyen kalır", () => {
    const plan = planDueCancellations({
      entries: [entry("vinLookup", inDays(-1)), entry("ocrIntake", inDays(5))],
      now,
      paidAddons: ["vinLookup", "ocrIntake"],
    })
    expect(plan.due.map((e) => e.key)).toEqual(["vinLookup"])
    expect(plan.removeKeys).toEqual(["vinLookup"])
    expect([...plan.removeFeatures].sort()).toEqual([...addonFeaturesFor(["vinLookup"])].sort())
    expect(plan.remaining.map((e) => e.key)).toEqual(["ocrIntake"])
  })

  test("satın alınmamış görünen girdi özelliği kapatmaz, yalnız listeden düşer", () => {
    const plan = planDueCancellations({ entries: [entry("vinLookup", now)], now, paidAddons: ["ocrIntake"] })
    expect(plan.due).toHaveLength(1)
    expect(plan.removeKeys).toEqual([])
    expect(plan.removeFeatures).toEqual([])
  })

  test("kalan ücretli anahtarın özellikleri korunur", () => {
    const shared = addonFeaturesFor(["vinLookup"]).filter((f) => addonFeaturesFor(["ocrIntake"]).includes(f))
    const plan = planDueCancellations({ entries: [entry("vinLookup", now)], now, paidAddons: ["vinLookup", "ocrIntake"] })
    for (const f of shared) expect(plan.removeFeatures).not.toContain(f)
    for (const f of addonFeaturesFor(["ocrIntake"])) expect(plan.removeFeatures).not.toContain(f)
  })

  test("denetim kaydı için kapanan özellikler girdi başına ayrılır", () => {
    const both = planDueCancellations({
      entries: [entry("vinLookup", now), entry("ocrIntake", now)],
      now,
      paidAddons: ["vinLookup", "ocrIntake"],
    })
    expect([...(both.removedFeaturesByKey.vinLookup ?? [])].sort()).toEqual([...addonFeaturesFor(["vinLookup"])].sort())
    expect([...(both.removedFeaturesByKey.ocrIntake ?? [])].sort()).toEqual([...addonFeaturesFor(["ocrIntake"])].sort())
    const unpaid = planDueCancellations({ entries: [entry("vinLookup", now)], now, paidAddons: ["ocrIntake"] })
    expect(unpaid.removedFeaturesByKey.vinLookup).toEqual([])
  })

  test("hasDueCancellation yalnız vadesi gelmiş girdide doğru", () => {
    expect(hasDueCancellation(json(entry("vinLookup", inDays(1))), now)).toBe(false)
    expect(hasDueCancellation(json(entry("vinLookup", now)), now)).toBe(true)
    expect(hasDueCancellation(null, now)).toBe(false)
  })
})

describe("vadesi gelen ek şube girdisi (#1122)", () => {
  test("multiBranch anahtarı ve özelliği kapatılmaz; girdi dueBranchSlots'ta ve listeden düşer", () => {
    const branch = { ...entry("multiBranch", now), quantity: 2 }
    const plan = planDueCancellations({
      entries: [branch, entry("vinLookup", now)],
      now,
      paidAddons: ["multiBranch", "vinLookup"],
    })
    expect(plan.dueBranchSlots).toEqual(branch)
    expect(plan.removeKeys).toEqual(["vinLookup"])
    expect(plan.removeFeatures).not.toContain("multiBranch")
    expect(plan.removedFeaturesByKey.multiBranch).toBeUndefined()
    expect(plan.due).toHaveLength(2)
    expect(plan.remaining).toEqual([])
  })
  test("vadesi gelmemiş ek şube girdisi dueBranchSlots olmaz", () => {
    const plan = planDueCancellations({ entries: [entry("multiBranch")], now, paidAddons: ["multiBranch"] })
    expect(plan.dueBranchSlots).toBeNull()
    expect(plan.remaining).toHaveLength(1)
  })
})

describe("ayarlar satırı durumu", () => {
  const base = {
    isAccountWorkshop: true,
    subscriptionStatus: "active",
    currentPeriodEnd: periodEnd,
    ...paidVinOcr,
    addonCancellations: null,
    branchSlots: { cancellable: 0, pending: null },
    now,
  }

  test("ücretli iki ek özellik iptal edilebilir; şube hakkı bu listede yok", () => {
    expect(buildAddonCancelState(base)).toEqual({
      cancellable: ["vinLookup", "ocrIntake"],
      pending: [],
      branchSlots: { cancellable: 0, pending: null },
    })
  })

  test("ek şube girdisi genel bekleyen listede yer almaz (satır 'İptal edilecek' rozeti almaz); ek şube durumu aynen taşınır (#1122)", () => {
    const branchSlots = { cancellable: 0, pending: { quantity: 2, effectiveAt: periodEnd, resumable: true } }
    const state = buildAddonCancelState({
      ...base,
      paidAddons: [...base.paidAddons, "multiBranch"],
      addonCancellations: json({ ...entry("multiBranch"), quantity: 2 }),
      branchSlots,
    })
    expect(state.pending).toEqual([])
    expect(state.branchSlots).toBe(branchSlots)
  })

  test("iptali bekleyen anahtar düğme yerine bekleyen satır olur; geri alınabilirlik dönemden gelir", () => {
    const state = buildAddonCancelState({ ...base, addonCancellations: json(entry("vinLookup")) })
    expect(state.cancellable).toEqual(["ocrIntake"])
    expect(state.pending).toEqual([{ key: "vinLookup", effectiveAt: periodEnd, resumable: true }])
    const extended = buildAddonCancelState({ ...base, currentPeriodEnd: inDays(50), addonCancellations: json(entry("vinLookup")) })
    expect(extended.pending[0]?.resumable).toBe(false)
  })

  test("vadesi geçmiş ya da artık satın alınmamış girdi bekleyen satır olarak gösterilmez", () => {
    const overdue = buildAddonCancelState({ ...base, addonCancellations: json(entry("vinLookup", inDays(-1))) })
    expect(overdue.pending).toEqual([])
    const atNow = buildAddonCancelState({ ...base, addonCancellations: json(entry("vinLookup", now)) })
    expect(atNow.pending).toEqual([])
    const unpaid = buildAddonCancelState({ ...base, paidAddons: ["ocrIntake"], addonCancellations: json(entry("vinLookup")) })
    expect(unpaid.pending).toEqual([])
  })

  test("dönem sonu bilinmiyorsa (currentPeriodEnd yok) iptal edilebilir ek özellik yok", () => {
    expect(buildAddonCancelState({ ...base, currentPeriodEnd: null }).cancellable).toEqual([])
  })

  test("admin tanımlı (ödenmemiş) ek özellikte ve şubede düğme yok", () => {
    expect(buildAddonCancelState({ ...base, paidAddons: [] }).cancellable).toEqual([])
    expect(buildAddonCancelState({ ...base, isAccountWorkshop: false })).toEqual(EMPTY_ADDON_CANCEL_STATE)
  })
})

describe("addonResumeDescription (#1180)", () => {
  test("tek ek şube hakkında tekil", () => {
    expect(addonResumeDescription("multiBranch", 1, "20 Aralık 2026")).toBe(
      "1 ek şube hakkının iptali geri alınacak. Bu hak 20 Aralık 2026 tarihindeki yenilemeye dahil edilir ve ücretlendirilir; yeni şube açmak için hemen kullanılabilir. Şimdi ödeme alınmaz.",
    )
  })

  test("birden çok ek şube hakkında çoğul", () => {
    const text = addonResumeDescription("multiBranch", 3, "20 Aralık 2026")
    expect(text).toStartWith("3 ek şube hakkının iptali geri alınacak. Bu haklar 20 Aralık 2026")
    expect(text).toEndWith("Şimdi ödeme alınmaz.")
  })

  test("hesap lisansında adı ve tarihi verir, şimdi ödeme alınmadığını söyler", () => {
    const text = addonResumeDescription("vinLookup", 1, "20 Aralık 2026")
    expect(text).toContain("20 Aralık 2026 tarihindeki yenilemeye dahil edilir")
    expect(text).not.toContain("ek şube")
    expect(text).toEndWith("Şimdi ödeme alınmaz.")
  })
})

describe("addonResumeTarget (#1219)", () => {
  const at = new Date(now.getTime() + 20 * day)
  const state = (over: Partial<AddonCancelState>): AddonCancelState => ({ ...EMPTY_ADDON_CANCEL_STATE, ...over })
  const cases: { name: string; state: AddonCancelState | undefined; key: string; want: ReturnType<typeof addonResumeTarget> }[] = [
    {
      name: "geri alınabilir VIN iptali → 1 adet, yenileme tarihi",
      state: state({ pending: [{ key: "vinLookup", effectiveAt: at, resumable: true }] }),
      key: "vinLookup",
      want: { key: "vinLookup", quantity: 1, effectiveAt: at },
    },
    {
      name: "geri alınamaz OCR iptali → null",
      state: state({ pending: [{ key: "ocrIntake", effectiveAt: at, resumable: false }] }),
      key: "ocrIntake",
      want: null,
    },
    {
      name: "ek şube iptali adetiyle (2)",
      state: state({ branchSlots: { cancellable: 0, pending: { quantity: 2, effectiveAt: at, resumable: true } } }),
      key: "multiBranch",
      want: { key: "multiBranch", quantity: 2, effectiveAt: at },
    },
    {
      name: "geri alınamaz ek şube iptali → null",
      state: state({ branchSlots: { cancellable: 0, pending: { quantity: 2, effectiveAt: at, resumable: false } } }),
      key: "multiBranch",
      want: null,
    },
    {
      name: "başka anahtarın girdisi → null",
      state: state({ pending: [{ key: "vinLookup", effectiveAt: at, resumable: true }] }),
      key: "ocrIntake",
      want: null,
    },
    { name: "bekleyen iptal yok → null", state: EMPTY_ADDON_CANCEL_STATE, key: "vinLookup", want: null },
    { name: "durum yok → null", state: undefined, key: "multiBranch", want: null },
  ]
  for (const c of cases) {
    test(c.name, () => {
      expect(addonResumeTarget(c.state, c.key)).toEqual(c.want)
    })
  }
})
