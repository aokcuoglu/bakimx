import { expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PlanPackages } from "./plan-packages"
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime"
import { getPublicAddonOffers } from "@/lib/plans-catalog"
import { resolveAddonRowViews } from "@/lib/billing/addon-row-state"

const common = { ownedTier: null, workshopName: "Test", hasPendingOrder: false, canPurchase: true } as const

test("herkese açık /fiyatlar canlı ek özelliklerin fiyatını gösterir, kapalılar Yakında kalır, satın alma yok (#1054)", () => {
  const html = renderToStaticMarkup(createElement(PlanPackages, { ...common, presentation: "public", checkoutBasePath: "/register" }))
  expect(html).toContain("Şaseden parça")
  for (const offer of getPublicAddonOffers().filter((o) => o.live)) expect(html).toContain(`${offer.monthlyLabel} · KDV dahil`)
  expect(html).toContain("Ek özellik")
  expect(html.match(/Yakında/g)).toHaveLength(2)
  expect(html).not.toContain("Satın al")
  expect(html).not.toContain("yakında açılacak")
})

test("ayarlar görünümü ek özellik fiyatını KDV dahil, kuruşsuz gösterir", () => {
  const views = resolveAddonRowViews(
    { subscriptionStatus: "active", planTier: "pro", currentPeriodEnd: new Date(Date.now() + 86_400_000 * 20), addons: [] } as never,
    { isAccountWorkshop: true },
  )
  const html = renderToStaticMarkup(
    createElement(PlanPackages, { ...common, presentation: "settings", checkoutBasePath: "/checkout", addonViews: views }),
  )
  expect(html).toContain("₺399/ay · KDV dahil")
  expect(html).toContain("₺3.990/yıl")
  expect(html).not.toContain("₺399,00")
  expect(html).toContain("Ek özellik")
})

test("planManageable=false (şube) 'Paketi yönet' ve dönem geçişini gizler, 'Mevcut' kalır (#1097)", () => {
  const props = {
    ...common,
    ownedTier: "pro",
    presentation: "settings",
    checkoutBasePath: "/checkout",
    currentCycle: "yearly",
    onManagePlan: () => {},
  } as const
  const open = renderToStaticMarkup(createElement(PlanPackages, props))
  expect(open).toContain("Paketi yönet")
  expect(open).toContain("Aylığa geç")
  const branch = renderToStaticMarkup(createElement(PlanPackages, { ...props, planManageable: false }))
  expect(branch).not.toContain("Paketi yönet")
  expect(branch).not.toContain("Aylığa geç")
  expect(branch).toContain("Mevcut")
})

test("şubede tek not: 'yöneticinizle görüşün' ve satır başı 'Ana şubeden yönetilir' yok; hesap sahibi olmayan kullanıcı eski metni görür (#1110)", () => {
  const ws = { subscriptionStatus: "active", planTier: "pro", currentPeriodEnd: new Date(Date.now() + 86_400_000 * 20), addons: [] } as never
  const props = { ...common, ownedTier: "pro", presentation: "settings", checkoutBasePath: "/checkout", canPurchase: false } as const
  const branch = renderToStaticMarkup(
    createElement(PlanPackages, { ...props, planManageable: false, addonViews: resolveAddonRowViews(ws, { isAccountWorkshop: false }) }),
  )
  expect(branch).not.toContain("yöneticinizle görüşün")
  expect(branch).not.toContain("Ana şubeden yönetilir")
  const member = renderToStaticMarkup(
    createElement(PlanPackages, { ...props, addonViews: resolveAddonRowViews(ws, { isAccountWorkshop: true }) }),
  )
  expect(member).toContain("Paket değişikliği için yöneticinizle görüşün.")
})

test("açık dönemli premium hesaba 'Paketi satın al' çıkmaz, devre dışı 'Dönem sonunda alınabilir' çıkar (#1193)", () => {
  const props = { ...common, presentation: "settings", checkoutBasePath: "/checkout", onSelectPlan: () => {} } as const
  const open = new Date(Date.now() + 86_400_000 * 20)
  const premium = renderToStaticMarkup(createElement(PlanPackages, { ...props, ownedTier: "premium", currentPeriodEnd: open }))
  expect(premium).toContain("Dönem sonunda alınabilir")
  expect(premium).toContain("aria-describedby=")
  expect(premium).toContain("Ödenmiş dönem sürerken paket değiştirilemez")
  // Aynı paket: "Mevcut paket".
  expect(renderToStaticMarkup(createElement(PlanPackages, { ...props, ownedTier: "pro", currentPeriodEnd: open }))).toContain("Mevcut paket")
  expect(premium).not.toContain("Paketi satın al")
  // Dönemi bitmiş premium ve eski paket hâlâ alabilir.
  const ended = new Date(Date.now() - 86_400_000)
  expect(renderToStaticMarkup(createElement(PlanPackages, { ...props, ownedTier: "premium", currentPeriodEnd: ended }))).toContain("Paketi satın al")
  expect(renderToStaticMarkup(createElement(PlanPackages, { ...props, ownedTier: "lite", currentPeriodEnd: open }))).toContain("Paketi satın al")
})

test("ayarlar satırları atlama kimliği taşır, herkese açık sayfa taşımaz; bekleyen iptal notu satıra bağlanır (#1193)", () => {
  const settings = renderToStaticMarkup(createElement(PlanPackages, { ...common, presentation: "settings", checkoutBasePath: "/checkout" }))
  expect(settings).toContain('id="ayarlar-ek-ozellik-vinLookup"')
  expect(settings).toContain('id="ayarlar-ek-ozellik-multiBranch"')
  const pub = renderToStaticMarkup(createElement(PlanPackages, { ...common, presentation: "public", checkoutBasePath: "/register" }))
  expect(pub).not.toContain("ayarlar-ek-ozellik-")
  const withNotice = renderToStaticMarkup(
    createElement(PlanPackages, {
      ...common,
      presentation: "settings",
      checkoutBasePath: "/checkout",
      addonNotice: { reason: "addonCancelPending", message: "Not", rowKey: "ocrIntake" },
    }),
  )
  expect(withNotice).toContain('href="#ayarlar-ek-ozellik-ocrIntake"')
  expect(withNotice).toContain("satırına git")
})

test("iptali bekleyen VIN satırı 'İptali geri al'ı gösterir; onay penceresi tıklanmadan çizilmez (#1219)", () => {
  const effectiveAt = new Date(Date.now() + 86_400_000 * 20)
  // Satır eylemi `useRouter` kullanır; uygulama yönlendiricisi bağlamı olmadan çizilmez.
  const html = renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: {} as AppRouterInstance }, createElement(PlanPackages, {
      ...common,
      ownedTier: "pro",
      presentation: "settings",
      checkoutBasePath: "/checkout",
      onCancelAddon: () => {},
      addonCancel: {
        cancellable: [],
        pending: [{ key: "vinLookup", effectiveAt, resumable: true }],
        branchSlots: { cancellable: 0, pending: null },
      },
    })),
  )
  expect(html).toContain("İptali geri al")
  expect(html).toContain("İptal edilecek")
  expect(html).not.toContain("yenilemeye dahil edilir ve ücretlendirilir")
})

test("dönemi süren premium hesapta 'Paketi yönet' kalır, dönem geçişi gizlenir; dönemsiz premium geçişi görür (#1406)", () => {
  const props = {
    ...common,
    presentation: "settings",
    checkoutBasePath: "/checkout",
    currentCycle: "yearly",
    onManagePlan: () => {},
    onSelectPlan: () => {},
  } as const
  const locked = renderToStaticMarkup(
    createElement(PlanPackages, { ...props, ownedTier: "premium", currentPeriodEnd: new Date(Date.now() + 86_400_000 * 20) }),
  )
  expect(locked).toContain("Paketi yönet")
  expect(locked).not.toContain("Aylığa geç")
  expect(locked).toContain("Dönem sonunda alınabilir")
  const noPeriod = renderToStaticMarkup(createElement(PlanPackages, { ...props, ownedTier: "premium", currentPeriodEnd: null }))
  expect(noPeriod).toContain("Aylığa geç")
})
