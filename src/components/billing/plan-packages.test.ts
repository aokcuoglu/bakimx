import { expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PlanPackages } from "./plan-packages"
import { resolveAddonRowViews } from "@/lib/billing/addon-row-state"

const common = { ownedTier: null, workshopName: "Test", hasPendingOrder: false, canPurchase: true } as const

test("herkese açık /fiyatlar canlı ek özelliklerin fiyatını gösterir, kapalılar Yakında kalır, satın alma yok (#1054)", () => {
  const html = renderToStaticMarkup(createElement(PlanPackages, { ...common, presentation: "public", checkoutBasePath: "/register" }))
  expect(html).toContain("Şaseden parça")
  expect(html).toContain("₺399/ay · KDV dahil")
  expect(html).toContain("₺249/ay")
  expect(html).toContain("₺749/ay")
  expect(html).toContain("Ek özellik")
  expect(html.match(/Yakında/g)).toHaveLength(2)
  expect(html).not.toContain("Satın al")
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
