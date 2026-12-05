import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { requireCashboxView } from "./view-access"

function redirectTarget(fn: () => void): string | null {
  try {
    fn()
    return null
  } catch (err) {
    const digest = (err as { digest?: string }).digest ?? ""
    return digest.startsWith("NEXT_REDIRECT") ? digest.split(";")[2] : null
  }
}

describe("requireCashboxView (#1488)", () => {
  test("sahip her zaman girer", () => {
    expect(redirectTarget(() => requireCashboxView({ role: "owner", teamPermissions: [] }))).toBeNull()
  })
  test("ekipsiz müdür girer", () => {
    expect(redirectTarget(() => requireCashboxView({ role: "manager" }))).toBeNull()
  })
  test("izinli ekip girer", () => {
    expect(redirectTarget(() => requireCashboxView({ role: "manager", teamPermissions: ["cashbox.manage"] }))).toBeNull()
  })
  test("kasa izni olmayan ekip izinli müdür /dashboard'a yönlenir", () => {
    expect(redirectTarget(() => requireCashboxView({ role: "manager", teamPermissions: ["records.create"] }))).toBe("/dashboard")
  })
})

describe("kasa kapıları kaynakta (#1488)", () => {
  const root = join(import.meta.dir, "../../app/(app)/cashbox")
  const read = (rel: string) => readFileSync(join(root, rel), "utf8")

  test("beş kasa sayfası paywall → getAppData → requireCashboxView sırasını izler", () => {
    for (const rel of ["page.tsx", "aging/page.tsx", "payments/page.tsx", "payments/[id]/page.tsx", "payments/new/page.tsx"]) {
      const src = read(rel)
      const paywall = src.indexOf("getFeaturePaywall(")
      const app = src.indexOf("await getAppData()")
      const gate = src.indexOf("requireCashboxView(user)")
      expect(paywall, rel).toBeGreaterThan(-1)
      expect(app, rel).toBeGreaterThan(paywall)
      expect(gate, rel).toBeGreaterThan(app)
      // İlk veri sorgusu (prisma / lib/cashbox/queries çağrısı) kapıdan sonra gelir.
      // `await Promise.all([` ve `await prisma.` biçimleri dahil ilk veri erişimi kapıdan sonra gelir.
      const firstQuery = src.search(/Promise\.all\(|prisma\.|await get(?:Cashbox|Recent|Open|PaymentMethod|Collections|ReceivableAging)\w*\(/)
      expect(firstQuery, `${rel}: sorgu bulunamadı`).toBeGreaterThan(-1)
      expect(firstQuery, rel).toBeGreaterThan(gate)
    }
  })

  test("getCustomerOrdersForPayment kasa iznini denetler", () => {
    const src = read("actions.ts")
    const block = src.slice(src.indexOf("export async function getCustomerOrdersForPayment"))
    expect(block.indexOf('assertCan(user, "cashbox.manage")')).toBeGreaterThan(-1)
    expect(block.indexOf('assertCan(user, "cashbox.manage")')).toBeLessThan(block.indexOf("prisma."))
    expect(block).not.toContain("requireWritableWorkshop")
  })

  test("pano kasa kartını izinsiz kullanıcıya göstermez", () => {
    const src = readFileSync(join(import.meta.dir, "../../app/(app)/dashboard/page.tsx"), "utf8")
    expect(src).toContain('hasFeature(accessTier, "cashbox") && actorCan(user, "cashbox.manage")')
  })

  test("tahsilat bağlantıları kasa iznine bağlı", () => {
    const customer = readFileSync(join(import.meta.dir, "../../components/customers/customer-detail.tsx"), "utf8")
    expect(customer).toContain("canCashbox ? (")
    const page = readFileSync(join(import.meta.dir, "../../app/(app)/customers/[id]/page.tsx"), "utf8")
    expect(page).toContain('canCashbox={actorCan(user, "cashbox.manage")}')
    const panel = readFileSync(join(import.meta.dir, "../../components/orders/order-management-panel.tsx"), "utf8")
    expect(panel).toContain("href={canSendReminder ? `/cashbox/payments/${c.id}` : undefined}")
  })
})

describe("para yüzeyleri kaynakta (#1492)", () => {
  const app = join(import.meta.dir, "../..")
  const read = (rel: string) => readFileSync(join(app, rel), "utf8")

  test("bakiyeler ve tahsilat raporu sayfaları paywall → getAppData → requireCashboxView → sorgu sırasını izler", () => {
    for (const [rel, query] of [
      ["app/(app)/customers/balances/page.tsx", /prisma\./],
      ["app/(app)/reports/collections/page.tsx", /Promise\.all\(/],
    ] as const) {
      const src = read(rel)
      const paywall = src.indexOf("getFeaturePaywall(")
      const data = src.indexOf("await getAppData()")
      const gate = src.indexOf("requireCashboxView(user)")
      expect(paywall, rel).toBeGreaterThan(-1)
      expect(data, rel).toBeGreaterThan(paywall)
      expect(gate, rel).toBeGreaterThan(data)
      expect(src.search(query), rel).toBeGreaterThan(gate)
    }
  })

  test("analitik sayfası gelir sorgusunu ve bölümünü kasa iznine bağlar", () => {
    const src = read("app/(app)/analytics/page.tsx")
    expect(src).toContain('actorCan(user, "cashbox.manage")')
    expect(src).toContain("canCashbox ? getRevenueAnalytics(user.workshopId) : Promise.resolve(null)")
    expect(src.match(/getRevenueAnalytics\(/g)).toHaveLength(1)
    expect(src).toContain("{revenueAnalytics && (")
    expect(src).toContain("<HealthMetricCards health={health} canCashbox={canCashbox} />")
    expect(read("components/analytics/health-score-card.tsx")).toContain("{canCashbox && (\n        <MetricCard\n          label=\"Açık Alacak\"")
  })

  test("müşteri detayındaki bakiye listesi bağlantısı kasa iznine bağlı", () => {
    expect(read("components/customers/customer-detail.tsx")).toContain("{canCashbox && (\n        <DetailItem href=\"/customers/balances\"")
  })
})
