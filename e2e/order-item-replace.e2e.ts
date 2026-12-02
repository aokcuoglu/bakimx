import { expect, test, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { randomUUID } from "node:crypto"

// #1360 — "Kalemi düzenle" diyaloğunda "Başka parça ara" ile kalemin stok
// kartını değiştirmenin uçtan uca testi (#1339): iade/ayırma, yetersiz stok,
// özel satış fiyatı.
const db = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) })

let workshopId: string, orderId: string, email: string
let cardA: string, cardB: string, cardC: string
let itemId: string

const QTY = 2

test.beforeAll(async () => {
  if (process.env.NODE_ENV === "production" || !process.env.DATABASE_URL) throw new Error("Explicit non-production database required")
  const prefix = `item-replace-${randomUUID()}`
  const workshop = await db.workshop.create({ data: { loginCode: randomUUID(), name: prefix, phone: "05550000000", city: "İstanbul", address: "QA", approvalStatus: "approved", subscriptionStatus: "active", planTier: "premium" } })
  workshopId = workshop.id; email = `${prefix}@example.com`
  await db.user.create({ data: { workshopId, email, password: "unusable-qa-password", role: "owner", firstName: "QA" } })
  const customer = await db.customer.create({ data: { workshopId, firstName: "QA", lastName: "Değiştir", phone: "05550000000" } })
  const vehicle = await db.vehicle.create({ data: { workshopId, customerId: customer.id, plate: "QA REPL 1360", brand: "QA", model: "Test", catalogVehicleTypeId: 0 } })
  const intake = await db.vehicleIntakeForm.create({ data: { workshopId, customerId: customer.id, vehicleId: vehicle.id, customerComplaint: "Replace e2e" } })
  orderId = (await db.serviceOrder.create({ data: { workshopId, intakeFormId: intake.id } })).id
  const card = (name: string, stockQty: number, salePrice: number) =>
    db.partStockItem.create({ data: { workshopId, name, sku: name.replace(/\s/g, "-"), unit: "adet", stockQty, salePrice } }).then((p) => p.id)
  // A: kalem miktarı (2) zaten ayrılmış → 10 - 2 = 8 kaldı.
  cardA = await card("Replzeta Alfa filtre", 8, 10000)
  cardB = await card("Replzeta Beta filtre", 10, 25000)
  cardC = await card("Replzeta Gama filtre", 1, 30000)
  itemId = (await db.serviceOrderItem.create({ data: { workshopId, serviceOrderId: orderId, type: "part", name: "Replzeta Alfa filtre", sku: "Replzeta-Alfa-filtre", unit: "adet", quantity: QTY, unitPrice: 10000, totalPrice: 10000 * QTY, partId: cardA, source: "manual" } })).id
})

test.afterAll(async () => {
  if (workshopId) {
    const where = { workshopId }
    await db.auditLog.deleteMany({ where })
    await db.intakeTimelineEvent.deleteMany({ where })
    await db.stockMovement.deleteMany({ where })
    await db.serviceOrderItem.deleteMany({ where })
    await db.serviceOrder.deleteMany({ where })
    await db.vehicleIntakeForm.deleteMany({ where })
    await db.vehicle.deleteMany({ where })
    await db.customer.deleteMany({ where })
    await db.partStockItem.deleteMany({ where })
    await db.user.deleteMany({ where })
    await db.workshopSettings.deleteMany({ where })
    await db.workshop.delete({ where: { id: workshopId } })
  }
  await db.$disconnect()
})

const stock = async (id: string) => (await db.partStockItem.findUniqueOrThrow({ where: { id } })).stockQty

async function openSearchAndPick(page: Page, query: string, name: string) {
  // Dış kataloglar bu testin konusu değil; yalnız stok araması gerçek çalışır.
  await page.route("**/api/tecdoc/**", (route) => route.fulfill({ json: { articles: [] } }))
  await page.route("**/api/catalog/*/search?*", (route) => route.fulfill({ json: { products: [] } }))
  await page.goto(`/api/auth/dev-login?email=${encodeURIComponent(email)}&redirect=${encodeURIComponent(`/orders/${orderId}?tab=parca`)}`)
  // Satır eylemleri ⋯ menüsünde durur (menuOnly yerleşim).
  await page.getByRole("button", { name: /Replzeta .* işlemler$/ }).first().click()
  await page.getByRole("menuitem", { name: "Kalemi düzenle" }).click()
  const dialog = page.getByRole("dialog", { name: "Kalemi düzenle" })
  await dialog.getByRole("button", { name: "Başka parça ara" }).click()
  await dialog.getByPlaceholder("Parça no, adı, marka veya OEM ara…").fill(query)
  await page.getByRole("option", { name: new RegExp(name) }).click()
  const confirm = page.getByRole("alertdialog", { name: "Bu parça bu araca bağlı değil" })
  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "Yine de seç" }).click()
  await expect(confirm).toBeHidden()
  return dialog
}

test.describe.configure({ mode: "serial" })
// Dev sunucusunda ilk istek rotaları derler; varsayılan 30 sn yetmez.
test.setTimeout(90_000)

test("insufficient stock on the new card shows an error and changes nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const dialog = await openSearchAndPick(page, "Replzeta Gama", "Replzeta Gama filtre")
  await dialog.getByRole("button", { name: "Kaydet" }).click()
  await expect(page.locator("[data-sonner-toast][data-type=error]").first()).toBeVisible()
  await expect(dialog).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  const item = await db.serviceOrderItem.findUniqueOrThrow({ where: { id: itemId } })
  expect(item.partId).toBe(cardA)
  expect(item.name).toBe("Replzeta Alfa filtre")
  expect(await stock(cardA)).toBe(8)
  expect(await stock(cardC)).toBe(1)
  await expect(page.getByText("Replzeta Alfa filtre").filter({ visible: true }).first()).toBeVisible()
})

test("replacing the stock card returns A, reserves B and keeps a custom price", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const dialog = await openSearchAndPick(page, "Replzeta Beta", "Replzeta Beta filtre")
  // Seçim fiyatı kartın 250 TL'sine tazeler; kullanıcı özel fiyat yazar.
  const price = dialog.getByRole("textbox", { name: "Birim fiyat" })
  await expect(price).toHaveValue(/250/)
  await price.fill("175")
  await dialog.getByRole("button", { name: "Kaydet" }).click()
  await expect(dialog).toBeHidden({ timeout: 20_000 })

  expect(await stock(cardA)).toBe(8 + QTY)
  expect(await stock(cardB)).toBe(10 - QTY)
  const item = await db.serviceOrderItem.findUniqueOrThrow({ where: { id: itemId } })
  expect(item.partId).toBe(cardB)
  expect(item.name).toBe("Replzeta Beta filtre")
  expect(item.unitPrice).toBe(17500)
  await page.reload()
  await expect(page.getByText("Replzeta Beta filtre").filter({ visible: true }).first()).toBeVisible()
})
