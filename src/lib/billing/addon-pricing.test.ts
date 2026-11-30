import { describe, expect, test } from "bun:test"
import {
  formatAddonMinor,
  addonFeaturesFor,
  computeAddonProrationMinor,
  currentPaidAddonKeys,
  currentRenewalAddonInputs,
  effectiveRenewalAddonInputs,
  describeBillingOrder,
  pendingOrderActivationSubject,
  evaluateAddonOrderEligibility,
  isAddonPeriodOpen,
  isPerBranchAddon,
  isReleasableExpiredAddonOrder,
  getAddonPriceMinor,
  isAddonOrderKey,
  effectivePaidAddonKeys,
  parseAddonOrderLines,
  paidAddonKeysAfterFeatureChange,
  priceAddonOrder,
  priceRenewalAddonLines,
  getOrderAmountSplit,
  FIRST_PURCHASE_ADDON_KEYS,
  offerableFirstPurchaseAddonKeys,
  trialOpenAddonKeys,
  evaluatePackageAddonSelection,
  packageOrderAddonKeys,
} from "@/lib/billing/addon-pricing"
import { effectivePaidBranchSlots } from "@/lib/billing/branch-slots"

const now = new Date("2026-01-01T00:00:00Z")
const day = 86_400_000
const inDays = (n: number) => new Date(now.getTime() + n * day)

test("fiyatlar kuruş; yıllık = 10 × aylık", () => {
  expect(getAddonPriceMinor("vinLookup", "monthly")).toBe(39_900)
  expect(getAddonPriceMinor("ocrIntake", "monthly")).toBe(24_900)
  expect(getAddonPriceMinor("multiBranch", "yearly")).toBe(749_000)
  for (const k of ["vinLookup", "ocrIntake", "multiBranch"] as const) {
    expect(getAddonPriceMinor(k, "yearly")).toBe(getAddonPriceMinor(k, "monthly") * 10)
  }
})

test("fiyatsız kalem fırlatır", () => {
  expect(() => getAddonPriceMinor("aiAssistant" as never, "monthly")).toThrow()
})

test("orantı: tam dönem tam fiyat, 1 gün 1 günlük, geçmiş fırlatır", () => {
  const full = 39_900
  expect(computeAddonProrationMinor({ fullAmountMinor: full, cycle: "monthly", currentPeriodEnd: inDays(30), now })).toBe(full)
  expect(computeAddonProrationMinor({ fullAmountMinor: full, cycle: "monthly", currentPeriodEnd: inDays(90), now })).toBe(full)
  expect(computeAddonProrationMinor({ fullAmountMinor: full, cycle: "monthly", currentPeriodEnd: inDays(1), now })).toBe(Math.ceil(full / 30))
  expect(computeAddonProrationMinor({ fullAmountMinor: full, cycle: "monthly", currentPeriodEnd: new Date(now.getTime() + 1000), now })).toBe(Math.ceil(full / 30))
  expect(() => computeAddonProrationMinor({ fullAmountMinor: full, cycle: "monthly", currentPeriodEnd: now, now })).toThrow()
})

test("sipariş: adet çarpar, toplamlar tutar", () => {
  const r = priceAddonOrder({
    items: [{ key: "vinLookup", quantity: 1 }, { key: "multiBranch", quantity: 2 }],
    cycle: "monthly",
    currentPeriodEnd: inDays(30),
    now,
  })
  expect(r.lines[1].amountMinor).toBe(74_900 * 2)
  expect(r.amountMinor).toBe(39_900 + 74_900 * 2)
  expect(r.fullCycleAmountMinor).toBe(r.amountMinor)
  expect(r.lines[0].name).toBeTruthy()
})

test("parseAddonOrderLines bozuk girdiyi düşürür", () => {
  const ok = { key: "ocrIntake", name: "x", quantity: 1, unitAmountMinor: 5, amountMinor: 5 }
  expect(parseAddonOrderLines([ok, { ...ok, key: "zzz" }, null, { ...ok, quantity: 0 }, "a"])).toEqual([ok])
  expect(parseAddonOrderLines(undefined)).toEqual([])
  expect(isAddonOrderKey("vinLookup")).toBe(true)
  expect(isAddonOrderKey("eInvoice")).toBe(false)
})

test("addonFeaturesFor tekilleştirir", () => {
  expect(addonFeaturesFor(["vinLookup", "vinLookup", "ocrIntake"]).sort()).toEqual(["ocrIntake", "partsCatalog", "vinLookup"])
})

test("describeBillingOrder paket ve ek özellik", () => {
  const pkg = describeBillingOrder({ type: "new_purchase", planTier: "pro", billingCycle: "yearly" })
  expect(pkg.title).toBe("Servis Paketi")
  expect(pkg.cycleLabel).toBe("Yıllık")
  expect(pkg.lines[0].amountMinor).toBeNull()
  const line = { key: "vinLookup", name: "Şaseden parça", quantity: 1, unitAmountMinor: 100, amountMinor: 100 }
  const one = describeBillingOrder({ type: "addon", planTier: "pro", billingCycle: "monthly", addonLines: [line] })
  expect(one.title).toBe("Ek özellik: Şaseden parça")
  expect(one.lines).toEqual([{ label: "Şaseden parça", amountMinor: 100 }])
  const two = describeBillingOrder({ type: "addon", planTier: "pro", billingCycle: "monthly", addonLines: [line, { ...line, key: "ocrIntake" }] })
  expect(two.title).toBe("Ek özellik")
  expect(two.lines).toHaveLength(2)
  const slots = { key: "multiBranch", name: "Çoklu şube", quantity: 3, unitAmountMinor: 100, amountMinor: 300 }
  expect(describeBillingOrder({ type: "addon", planTier: "pro", billingCycle: "monthly", addonLines: [slots] }).title).toBe("Ek özellik: Çoklu şube × 3")
})

test("formatAddonMinor: tam liralar kuruşsuz, kuruş yalnız sıfır değilse", () => {
  const norm = (v: string) => v.replace(/\s/g, " ")
  expect(norm(formatAddonMinor(39_900))).toBe("₺399")
  expect(norm(formatAddonMinor(399_000))).toBe("₺3.990")
  expect(norm(formatAddonMinor(21_280))).toBe("₺212,80")
  expect(norm(formatAddonMinor(21_250))).toBe("₺212,50")
})

describe("ek özellik uygunluğu (#829)", () => {
  const ok = {
    isAccountWorkshop: true,
    subscriptionStatus: "active",
    currentPeriodEnd: inDays(10),
    now,
    items: [{ key: "vinLookup" as const, owned: false, quantity: 1 }],
    extraBranchSlots: 0,
    pendingBranchSlotCancellation: 0,
    pending: null,
  }
  const reason = (over: Partial<typeof ok>) => {
    const r = evaluateAddonOrderEligibility({ ...ok, ...over })
    return r.ok ? "ok" : r.reason
  }

  test("her kapı kendi nedenini döndürür", () => {
    expect(reason({})).toBe("ok")
    expect(reason({ isAccountWorkshop: false })).toBe("not_account")
    expect(reason({ subscriptionStatus: "trial" })).toBe("no_open_period")
    expect(reason({ currentPeriodEnd: null })).toBe("no_open_period")
    expect(reason({ currentPeriodEnd: inDays(-1) })).toBe("no_open_period")
    expect(reason({ currentPeriodEnd: now })).toBe("no_open_period")
    expect(reason({ items: [{ key: "vinLookup", owned: true, quantity: 1 }] })).toBe("already_owned")
    expect(reason({ pending: "own" })).toBe("pending_own")
    // #1122: bekleyen ek şube iptali varken yeni hak alınamaz; öteki kalemler etkilenmez.
    const branch = [{ key: "multiBranch" as const, owned: true, quantity: 1 }]
    expect(reason({ items: branch })).toBe("ok")
    expect(reason({ items: branch, pendingBranchSlotCancellation: 1 })).toBe("branch_cancel_pending")
    expect(reason({ pendingBranchSlotCancellation: 1 })).toBe("ok")
    expect(reason({ pending: "tax" })).toBe("pending_tax")
  })

  test("hata iletileri Türkçe ve ürün adını taşır", () => {
    const r = evaluateAddonOrderEligibility({ ...ok, items: [{ key: "vinLookup", owned: true, quantity: 1 }] })
    expect(!r.ok && r.error).toBe("Şaseden parça zaten hesabınızda açık.")
  })

  test("birim katalogdan: yalnız şube kalemi çok adetli olabilir", () => {
    expect(isPerBranchAddon("multiBranch")).toBe(true)
    expect(isPerBranchAddon("vinLookup")).toBe(false)
    expect(isPerBranchAddon("ocrIntake")).toBe(false)
  })

  test("dönemi bitmiş + canlı işlemsiz bekleyen ek özellik siparişi serbest bırakılır", () => {
    const o = { type: "addon", status: "pending_payment" }
    expect(isReleasableExpiredAddonOrder(o, inDays(-1), [], now)).toBe(true)
    expect(isReleasableExpiredAddonOrder(o, null, [], now)).toBe(true)
    expect(isReleasableExpiredAddonOrder(o, inDays(-1), [{ status: "failed" }, { status: "expired" }], now)).toBe(true)
    // açık dönemde bekleyen sipariş eskisi gibi engeller
    expect(isReleasableExpiredAddonOrder(o, inDays(5), [], now)).toBe(false)
    // canlı / tamamlanmış kart işlemi varsa dokunulmaz
    for (const status of ["initiated", "callback_received", "completed"]) {
      expect(isReleasableExpiredAddonOrder(o, inDays(-1), [{ status }], now)).toBe(false)
    }
    // paket siparişi hiç serbest bırakılmaz
    expect(isReleasableExpiredAddonOrder({ type: "renewal", status: "pending_payment" }, inDays(-1), [], now)).toBe(false)
  })

  test("isAddonPeriodOpen: yalnız aktif ve bitmemiş dönem", () => {
    expect(isAddonPeriodOpen({ subscriptionStatus: "active", currentPeriodEnd: inDays(1) }, now)).toBe(true)
    expect(isAddonPeriodOpen({ subscriptionStatus: "active", currentPeriodEnd: inDays(-1) }, now)).toBe(false)
    expect(isAddonPeriodOpen({ subscriptionStatus: "trial", currentPeriodEnd: inDays(1) }, now)).toBe(false)
    expect(isAddonPeriodOpen(null, now)).toBe(false)
  })
})

describe("yenilemede ek özellik kalemleri (#1049)", () => {
  test("tam dönem fiyatı, adet 1, ADDON_ORDER_KEYS sırasında", () => {
    const monthly = priceRenewalAddonLines({ keys: ["ocrIntake", "vinLookup"], cycle: "monthly" })
    expect(monthly.map((l) => l.key)).toEqual(["vinLookup", "ocrIntake"])
    expect(monthly.map((l) => l.amountMinor)).toEqual([39_900, 24_900])
    expect(monthly.every((l) => l.quantity === 1 && l.unitAmountMinor === l.amountMinor)).toBe(true)
    const yearly = priceRenewalAddonLines({ keys: ["vinLookup"], cycle: "yearly" })
    expect(yearly[0].amountMinor).toBe(399_000)
  })

  test("multiBranch anahtarı tek başına kalem eklemez; bilinmeyen anahtarlar atlanır; boş girdi boş döner", () => {
    expect(priceRenewalAddonLines({ keys: ["multiBranch", "bogus", "vinLookup"], cycle: "monthly" }).map((l) => l.key)).toEqual(["vinLookup"])
    expect(priceRenewalAddonLines({ keys: [], cycle: "monthly" })).toEqual([])
    expect(priceRenewalAddonLines({ keys: ["multiBranch"], cycle: "monthly", paidBranchSlots: 0 })).toEqual([])
  })

  test("ücretli ek şube hakkı: multiBranch kalemi adet × tam dönem fiyatı (#1087)", () => {
    const monthly = priceRenewalAddonLines({ keys: ["vinLookup", "multiBranch"], cycle: "monthly", paidBranchSlots: 3 })
    expect(monthly.map((l) => l.key)).toEqual(["vinLookup", "multiBranch"])
    expect(monthly[1]).toMatchObject({ quantity: 3, unitAmountMinor: 74_900, amountMinor: 74_900 * 3 })
    const yearly = priceRenewalAddonLines({ keys: [], cycle: "yearly", paidBranchSlots: 2 })
    expect(yearly).toHaveLength(1)
    expect(yearly[0]).toMatchObject({ quantity: 2, unitAmountMinor: 749_000, amountMinor: 1_498_000 })
  })

  test("effectivePaidAddonKeys: özelliği admin tarafından kapatılmış anahtar tahsil edilmez", () => {
    const vin = addonFeaturesFor(["vinLookup"])
    expect(effectivePaidAddonKeys({ paidAddons: ["vinLookup", "ocrIntake", "bogus"], addons: [...vin], addonCancellations: null })).toEqual(["vinLookup"])
    expect(effectivePaidAddonKeys({ paidAddons: ["vinLookup"], addons: [], addonCancellations: null })).toEqual([])
  })

  test("effectivePaidAddonKeys: dönem sonunda iptale alınmış anahtar yenilemede tahsil edilmez (#1052)", () => {
    const addons = [...addonFeaturesFor(["vinLookup", "ocrIntake"])]
    const addonCancellations = [
      { key: "vinLookup", quantity: 1, effectiveAt: inDays(5).toISOString(), requestedAt: now.toISOString(), requestedByUserId: "u1" },
    ]
    expect(effectivePaidAddonKeys({ paidAddons: ["vinLookup", "ocrIntake"], addons, addonCancellations })).toEqual(["ocrIntake"])
    expect(effectivePaidAddonKeys({ paidAddons: ["vinLookup", "ocrIntake"], addons, addonCancellations: null })).toEqual([
      "vinLookup",
      "ocrIntake",
    ])
  })

  const line = { key: "vinLookup", name: "VIN ile araç tanıma", quantity: 1, unitAmountMinor: 39_900, amountMinor: 39_900 }

  test("getOrderAmountSplit: addon, kalemli paket ve eski sipariş", () => {
    expect(getOrderAmountSplit({ type: "addon", amountMinor: 500 })).toEqual({ packageAmountMinor: 0, addonAmountMinor: 500 })
    expect(getOrderAmountSplit({ type: "renewal", amountMinor: 139_900, addonLines: [line] })).toEqual({
      packageAmountMinor: 100_000,
      addonAmountMinor: 39_900,
    })
    expect(getOrderAmountSplit({ type: "renewal", amountMinor: 100_000 })).toEqual({ packageAmountMinor: 100_000, addonAmountMinor: 0 })
    expect(getOrderAmountSplit({ type: "renewal", amountMinor: 100, addonLines: [line] }).packageAmountMinor).toBe(0)
  })

  test("describeBillingOrder kalemli paket siparişi", () => {
    const d = describeBillingOrder({ type: "renewal", planTier: "pro", billingCycle: "monthly", addonLines: [line], amountMinor: 139_900 })
    expect(d.title).toBe("Servis Paketi + ek özellikler")
    expect(d.lines).toEqual([
      { label: "Servis Paketi", amountMinor: 100_000 },
      { label: "VIN ile araç tanıma", amountMinor: 39_900 },
    ])
    const plain = describeBillingOrder({ type: "renewal", planTier: "pro", billingCycle: "monthly", amountMinor: 100_000 })
    expect(plain.title).toBe("Servis Paketi")
    expect(plain.lines).toEqual([{ label: "Servis Paketi", amountMinor: null }])
  })

  test("paidAddonKeysAfterFeatureChange: özelliklerinden biri kapanan anahtar düşer", () => {
    const all = addonFeaturesFor(["vinLookup", "ocrIntake"])
    expect(paidAddonKeysAfterFeatureChange(["vinLookup", "ocrIntake"], all)).toEqual(["vinLookup", "ocrIntake"])
    const withoutOcr = all.filter((f) => !addonFeaturesFor(["ocrIntake"]).includes(f) || addonFeaturesFor(["vinLookup"]).includes(f))
    expect(paidAddonKeysAfterFeatureChange(["vinLookup", "ocrIntake"], withoutOcr)).toEqual(["vinLookup"])
    expect(paidAddonKeysAfterFeatureChange(["vinLookup"], [])).toEqual([])
  })
})

describe("ek şube hakkı satışı (#1087)", () => {
  const base = {
    isAccountWorkshop: true,
    subscriptionStatus: "active",
    currentPeriodEnd: inDays(10),
    now,
    pending: null,
  }
  const slotOrder = (quantity: number, extraBranchSlots: number, owned = true) =>
    evaluateAddonOrderEligibility({ ...base, extraBranchSlots, items: [{ key: "multiBranch", owned, quantity }] })

  test("şube başına kalemde already_owned yoktur: açık olsa da hak alınabilir", () => {
    expect(slotOrder(1, 1, true)).toEqual({ ok: true })
    expect(slotOrder(20, 0, true)).toEqual({ ok: true })
  })

  test("extraBranchSlots + adet > 20 slot_limit; mesaj kalan adedi söyler", () => {
    const r = slotOrder(5, 18)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.reason).toBe("slot_limit")
      expect(r.error).toBe("En fazla 20 ek şube hakkı alınabilir; şu an en çok 2 adet ekleyebilirsiniz.")
    }
    expect(slotOrder(2, 18)).toEqual({ ok: true })
    expect(slotOrder(1, 20).ok).toBe(false)
  })

  test("describeBillingOrder paket siparişinde de × n yazar", () => {
    const line = { key: "multiBranch", name: "Çoklu şube", quantity: 3, unitAmountMinor: 74_900, amountMinor: 224_700 }
    const d = describeBillingOrder({ type: "renewal", planTier: "pro", billingCycle: "monthly", addonLines: [line], amountMinor: 324_700 })
    expect(d.lines[1]).toEqual({ label: "Çoklu şube × 3", amountMinor: 224_700 })
  })

  test("kıstelyevm: tutar birim × adet", () => {
    const r = priceAddonOrder({
      items: [{ key: "multiBranch", quantity: 3 }],
      cycle: "monthly",
      currentPeriodEnd: inDays(15),
      now,
    })
    const unit = Math.ceil(74_900 * (15 / 30))
    expect(r.lines[0].unitAmountMinor).toBe(unit)
    expect(r.amountMinor).toBe(unit * 3)
    expect(r.fullCycleAmountMinor).toBe(74_900 * 3)
  })
})

describe("ilk satın almada paketle ek özellik (#1053)", () => {
  const base = {
    isAccountWorkshop: true,
    subscriptionStatus: "trialing" as string | null,
    currentPeriodEnd: null as Date | null,
    addons: [] as string[],
    paidAddons: [] as string[],
    addonCancellations: null as unknown,
    now,
  }

  test("sunulanlar yalnız satılan, yayında, hesap lisanslı kalemler: ek şube / e-Fatura / AI yok", () => {
    expect([...FIRST_PURCHASE_ADDON_KEYS]).toEqual(["vinLookup", "ocrIntake"])
    const keys = offerableFirstPurchaseAddonKeys(base) as string[]
    for (const never of ["multiBranch", "eInvoice", "aiAssistant"]) expect(keys).not.toContain(never)
  })

  test("deneme → ikisi de sunulur (deneme erişimi sahiplik sayılmaz)", () => {
    expect(offerableFirstPurchaseAddonKeys(base)).toEqual(["vinLookup", "ocrIntake"])
  })

  test("açık ücretli dönem → boş (orantılı satın alma penceresi kullanılır)", () => {
    expect(offerableFirstPurchaseAddonKeys({ ...base, subscriptionStatus: "active", currentPeriodEnd: inDays(10) })).toEqual([])
  })

  test("dönemi bitmiş hesap → ücretli olanlar dışındakiler", () => {
    const expired = {
      ...base,
      subscriptionStatus: "active",
      currentPeriodEnd: inDays(-1),
      addons: ["ocrIntake"],
      paidAddons: ["ocrIntake"],
    }
    expect(offerableFirstPurchaseAddonKeys(expired)).toEqual(["vinLookup"])
  })

  test("admin tanımlı (ücretsiz) ek özellik sunulmaz; yarım tanım sahiplik sayılmaz", () => {
    expect(offerableFirstPurchaseAddonKeys({ ...base, addons: ["vinLookup", "partsCatalog"] })).toEqual(["ocrIntake"])
    expect(offerableFirstPurchaseAddonKeys({ ...base, addons: ["partsCatalog"] })).toEqual(["vinLookup", "ocrIntake"])
  })

  test("admin kapattığı ücretli anahtar yeniden sunulur", () => {
    expect(offerableFirstPurchaseAddonKeys({ ...base, paidAddons: ["ocrIntake"], addons: [] })).toEqual(["vinLookup", "ocrIntake"])
  })

  test("şube → boş", () => {
    expect(offerableFirstPurchaseAddonKeys({ ...base, isAccountWorkshop: false })).toEqual([])
  })

  test("denemede açık ipucu yalnız erişimi süren denemede", () => {
    const keys = ["vinLookup", "ocrIntake"] as const
    expect(trialOpenAddonKeys(keys, { isTrialing: true, hasAccess: true, accessTier: "premium" })).toEqual([...keys])
    expect(trialOpenAddonKeys(keys, { isTrialing: true, hasAccess: false, accessTier: "premium" })).toEqual([])
    expect(trialOpenAddonKeys(keys, { isTrialing: false, hasAccess: false, accessTier: "premium" })).toEqual([])
  })

  test("seçim doğrulaması: boş her zaman geçer, sıra katalogdan", () => {
    expect(evaluatePackageAddonSelection({ ...base, selected: [] })).toEqual({ ok: true, keys: [] })
    expect(evaluatePackageAddonSelection({ ...base, isAccountWorkshop: false, selected: [] })).toEqual({ ok: true, keys: [] })
    expect(evaluatePackageAddonSelection({ ...base, selected: ["ocrIntake", "vinLookup"] })).toEqual({
      ok: true,
      keys: ["vinLookup", "ocrIntake"],
    })
  })

  test("seçim doğrulaması: bilinmeyen / satılmayan / ek şube reddedilir", () => {
    for (const bogus of ["zzz", "eInvoice", "aiAssistant", "multiBranch"]) {
      expect(evaluatePackageAddonSelection({ ...base, selected: [bogus] })).toEqual({
        ok: false,
        error: "Bu ek özellik şu an satın alınamaz.",
      })
    }
  })

  test("seçim doğrulaması: hesapta açık olan reddedilir", () => {
    const r = evaluatePackageAddonSelection({ ...base, addons: ["ocrIntake"], selected: ["ocrIntake"] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain("zaten hesabınızda açık")
  })

  test("seçim doğrulaması: açık dönemde ve şubede reddedilir", () => {
    expect(
      evaluatePackageAddonSelection({ ...base, subscriptionStatus: "active", currentPeriodEnd: inDays(5), selected: ["vinLookup"] }),
    ).toEqual({ ok: false, error: "Ek özellikleri açık dönemde Ayarlar → Paketler’den satın alın." })
    expect(evaluatePackageAddonSelection({ ...base, isAccountWorkshop: false, selected: ["vinLookup"] }).ok).toBe(false)
  })

  test("seçilenler tam dönem fiyatıyla, paket döngüsünde kaleme dönüşür", () => {
    const sel = evaluatePackageAddonSelection({ ...base, selected: ["vinLookup", "ocrIntake"] })
    if (!sel.ok) throw new Error(sel.error)
    const yearly = priceRenewalAddonLines({ keys: sel.keys, cycle: "yearly" })
    expect(yearly.map((l) => [l.key, l.quantity, l.amountMinor])).toEqual([
      ["vinLookup", 1, 399_000],
      ["ocrIntake", 1, 249_000],
    ])
  })
})

describe("iptal edilen ek özellik yeniden alınabilir (#1052 × #1053)", () => {
  const VIN = addonFeaturesFor(["vinLookup"])
  const OCR = addonFeaturesFor(["ocrIntake"])
  const cancel = (key: string, effectiveAt: Date) => [
    { key, quantity: 1, effectiveAt: effectiveAt.toISOString(), requestedAt: inDays(-30).toISOString(), requestedByUserId: "u1" },
  ]
  // Dönemi bitmiş hesap; vinLookup iptali vadesi gelmiş ama henüz uygulanmamış.
  const expired = {
    isAccountWorkshop: true,
    subscriptionStatus: "active" as string | null,
    currentPeriodEnd: inDays(-1) as Date | null,
    addons: [...VIN, ...OCR],
    paidAddons: ["vinLookup", "ocrIntake"],
    addonCancellations: cancel("vinLookup", inDays(-1)) as unknown,
    now,
  }

  test("vadesi gelmiş iptal: anahtar sunulur ve seçim kabul edilir; kalan ücretli anahtar sunulmaz", () => {
    expect(offerableFirstPurchaseAddonKeys(expired)).toEqual(["vinLookup"])
    expect(evaluatePackageAddonSelection({ ...expired, selected: ["vinLookup"] })).toEqual({ ok: true, keys: ["vinLookup"] })
    expect(evaluatePackageAddonSelection({ ...expired, selected: ["ocrIntake"] }).ok).toBe(false)
  })

  test("dönem kapalıyken girdi effectiveAt'i henüz gelmemiş olsa da sahiplik düşer", () => {
    const later = { ...expired, addonCancellations: cancel("vinLookup", inDays(3)) }
    expect(offerableFirstPurchaseAddonKeys(later)).toEqual(["vinLookup"])
    expect(evaluatePackageAddonSelection({ ...later, selected: ["vinLookup"] }).ok).toBe(true)
  })

  test("iptal girdisi olmayan ücretli anahtar dönem bitince de sahip sayılır (yenilemede kalem olur)", () => {
    expect(offerableFirstPurchaseAddonKeys({ ...expired, addonCancellations: null })).toEqual([])
  })

  test("admin tanımlı (ödenmemiş) anahtarın girdisi sahipliği düşürmez", () => {
    const granted = { ...expired, paidAddons: ["ocrIntake"] }
    expect(offerableFirstPurchaseAddonKeys(granted)).toEqual([])
  })

  test("yeniden alınan anahtar sipariş kalemlerinde tam bir kez yer alır", () => {
    const sel = evaluatePackageAddonSelection({ ...expired, selected: ["vinLookup"] })
    if (!sel.ok) throw new Error(sel.error)
    // Fiyatlamadan önce iptal uygulanmamış (ham satır) ya da uygulanmış (taze satır): ikisinde de tek kalem.
    for (const row of [expired, { ...expired, paidAddons: ["ocrIntake"], addons: [...OCR], addonCancellations: null }]) {
      const lines = priceRenewalAddonLines({
        keys: packageOrderAddonKeys(effectivePaidAddonKeys(row), sel.keys),
        cycle: "monthly",
      })
      expect(lines.map((l) => l.key)).toEqual(["vinLookup", "ocrIntake"])
    }
  })
})

describe("paket siparişinin ek özellik anahtarları (#1053)", () => {
  test("ücretli olanlar + seçilenler birlikte, katalog sırasında", () => {
    expect(packageOrderAddonKeys(["ocrIntake"], ["vinLookup"])).toEqual(["vinLookup", "ocrIntake"])
    expect(packageOrderAddonKeys(["multiBranch"], ["ocrIntake", "vinLookup"])).toEqual(["vinLookup", "ocrIntake", "multiBranch"])
  })

  test("aynı anahtar iki kez gelse de tek kalem: çift tahsilat yok", () => {
    expect(packageOrderAddonKeys(["vinLookup"], ["vinLookup"])).toEqual(["vinLookup"])
    expect(packageOrderAddonKeys(["vinLookup", "vinLookup"], [])).toEqual(["vinLookup"])
  })

  test("seçim yoksa yalnız ücretli olanlar; ikisi de boşsa boş", () => {
    expect(packageOrderAddonKeys(["ocrIntake"], [])).toEqual(["ocrIntake"])
    expect(packageOrderAddonKeys([], [])).toEqual([])
  })

  test("şube: seçim reddedilir, seçimsiz siparişe yeni kalem eklenmez", () => {
    const branch = {
      isAccountWorkshop: false,
      subscriptionStatus: "trialing",
      currentPeriodEnd: null,
      addons: [],
      paidAddons: [],
      addonCancellations: null,
      now: new Date("2026-11-29T09:00:00.000Z"),
    }
    expect(evaluatePackageAddonSelection({ ...branch, selected: ["vinLookup"] }).ok).toBe(false)
    const none = evaluatePackageAddonSelection({ ...branch, selected: [] })
    expect(none).toEqual({ ok: true, keys: [] })
    if (none.ok) expect(packageOrderAddonKeys([], none.keys)).toEqual([])
  })
})

test("bekleyen sipariş metni ek özellikleri de anar (#1053)", () => {
  const line = { key: "vinLookup", name: "Şaseden parça", quantity: 1, unitAmountMinor: 100, amountMinor: 100 }
  expect(pendingOrderActivationSubject({ type: "new_purchase" })).toBe("paketiniz")
  expect(pendingOrderActivationSubject({ type: "new_purchase", addonLines: [] })).toBe("paketiniz")
  expect(pendingOrderActivationSubject({ type: "new_purchase", addonLines: [line] })).toBe("paketiniz ve ek özellikleriniz")
  expect(pendingOrderActivationSubject({ type: "addon", addonLines: [line] })).toBe("ek özelliğiniz")
  expect(pendingOrderActivationSubject({})).toBe("paketiniz")
})

describe("yenileme ve admin MRR'ının ortak girdileri (#1181)", () => {
  const future = new Date("2099-01-01T00:00:00.000Z").toISOString()
  const cancellation = (key: string, quantity = 1) => ({
    key,
    quantity,
    effectiveAt: future,
    requestedAt: now.toISOString(),
    requestedByUserId: null,
  })

  test("currentPaidAddonKeys: özellik süzgeci uygulanır, iptal girdisine bakılmaz", () => {
    const all = addonFeaturesFor(["vinLookup", "ocrIntake", "multiBranch"])
    expect(currentPaidAddonKeys({ paidAddons: ["vinLookup", "ocrIntake", "bogus"], addons: all })).toEqual([
      "vinLookup",
      "ocrIntake",
    ])
    // vinLookup yalnız vinLookup + partsCatalog birlikte açıkken kalır.
    expect(currentPaidAddonKeys({ paidAddons: ["vinLookup", "ocrIntake"], addons: ["vinLookup", "ocrIntake"] })).toEqual([
      "ocrIntake",
    ])
    expect(currentPaidAddonKeys({ paidAddons: ["vinLookup"], addons: ["vinLookup", "partsCatalog"] })).toEqual(["vinLookup"])
    expect(currentPaidAddonKeys({ paidAddons: ["ocrIntake"], addons: [] })).toEqual([])
    expect(currentPaidAddonKeys({ paidAddons: [], addons: all })).toEqual([])
  })

  const row = {
    paidAddons: ["vinLookup", "ocrIntake", "multiBranch"],
    addons: [...addonFeaturesFor(["vinLookup", "ocrIntake", "multiBranch"])],
    paidBranchSlots: 3,
    extraBranchSlots: 2,
    addonCancellations: [cancellation("vinLookup"), cancellation("multiBranch", 1)],
  }

  test("effectiveRenewalAddonInputs: yenilemenin iki çağrısıyla birebir aynı", () => {
    for (const w of [row, { ...row, addonCancellations: null }, { ...row, addons: ["ocrIntake"] }, { ...row, addonCancellations: "x" }]) {
      expect(effectiveRenewalAddonInputs(w)).toEqual({
        keys: effectivePaidAddonKeys(w),
        paidBranchSlots: effectivePaidBranchSlots(w),
      })
    }
    expect(effectiveRenewalAddonInputs(row)).toEqual({ keys: ["ocrIntake"], paidBranchSlots: 1 })
  })

  test("currentRenewalAddonInputs: bekleyen iptalleri yok sayar, süzgeç ve limit uygulanır", () => {
    expect(currentRenewalAddonInputs(row)).toEqual({ keys: ["vinLookup", "ocrIntake", "multiBranch"], paidBranchSlots: 2 })
    expect(currentRenewalAddonInputs(row)).toEqual(effectiveRenewalAddonInputs({ ...row, addonCancellations: null }))
    expect(currentRenewalAddonInputs({ ...row, addons: ["ocrIntake"] })).toEqual({ keys: ["ocrIntake"], paidBranchSlots: 0 })
  })
})
