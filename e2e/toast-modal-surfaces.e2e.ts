import { expect, test, type Locator, type Page } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"
import { randomUUID } from "node:crypto"

import { TOAST_TOP_LANE_PX } from "../src/components/ui/toast-layer"

const db = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) })
let workshopId: string, orderId: string, email: string

test.beforeAll(async () => {
  if (process.env.NODE_ENV === "production" || !process.env.DATABASE_URL) throw new Error("Explicit non-production database required")
  const prefix = `toast-modal-${randomUUID()}`
  const workshop = await db.workshop.create({ data: { loginCode: randomUUID(), name: prefix, phone: "05550000000", city: "İstanbul", address: "QA", approvalStatus: "approved", subscriptionStatus: "active", planTier: "premium" } })
  workshopId = workshop.id; email = `${prefix}@example.com`
  await db.user.create({ data: { workshopId, email, password: "unusable-qa-password", role: "owner", firstName: "QA" } })
  const customer = await db.customer.create({ data: { workshopId, firstName: "QA", lastName: "Toast", phone: "05550000000" } })
  const vehicle = await db.vehicle.create({ data: { workshopId, customerId: customer.id, plate: "QA TOAST 1320", brand: "QA", model: "Test", catalogVehicleTypeId: 0 /* Sentetik kimlik: arama sağlayıcısına gitmez. */ } })
  const intake = await db.vehicleIntakeForm.create({ data: { workshopId, customerId: customer.id, vehicleId: vehicle.id, customerComplaint: "Toast/modal e2e" } })
  orderId = (await db.serviceOrder.create({ data: { workshopId, intakeFormId: intake.id } })).id
  await db.partStockItem.create({ data: { workshopId, name: "QA Toast Filtre", sku: "QA-TOAST-1", stockQty: 5, salePrice: 10000 } })
})
test.afterAll(async () => {
  if (workshopId) {
    const where = { workshopId }
    await db.auditLog.deleteMany({ where })
    await db.intakeTimelineEvent.deleteMany({ where })
    await db.internalNote.deleteMany({ where })
    await db.stockMovement.deleteMany({ where })
    await db.serviceOrderItem.deleteMany({ where })
    await db.partStockItem.deleteMany({ where })
    await db.serviceOrder.deleteMany({ where })
    await db.vehicleIntakeForm.deleteMany({ where })
    await db.vehicle.deleteMany({ where })
    await db.customer.deleteMany({ where })
    await db.user.deleteMany({ where })
    await db.workshopSettings.deleteMany({ where })
    await db.workshop.delete({ where: { id: workshopId } })
  }
  await db.$disconnect()
})

const TOASTER = "[data-sonner-toaster]"
const TOAST = "[data-sonner-toast]"

/**
 * sonner toast'ı 4 sn sonra kaldırır; yavaş bir geliştirme sunucusunda adımlar bu
 * süreyi aşar ve test toast'ın varlığına bağlı olduğu için salınır. sonner
 * sayacını sekme gizliyken duraklatır (`document.hidden`), bu yüzden sayfayı
 * "gizli" gösteririz: toast, biz kapatana kadar kalır. Toast'ın kendi
 * davranışı (Alt+T, odak) bundan etkilenmez.
 */
async function login(page: Page, redirect: string, width: number) {
  await page.addInitScript(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true })
  })
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`/api/auth/dev-login?email=${encodeURIComponent(email)}&redirect=${encodeURIComponent(redirect)}`)
}

async function expectToast(page: Page) {
  await expect(page.locator(TOAST).first()).toBeVisible()
}

const focusIn = (page: Page, selector: string) =>
  page.evaluate((sel) => document.activeElement?.closest(sel) != null, selector)

async function expectToastRoundTrip(page: Page, modal: Locator, modalSelector: string) {
  await expectToast(page)
  await page.keyboard.press("Alt+KeyT")
  await expect.poll(() => focusIn(page, TOASTER)).toBe(true)
  await page.keyboard.press("Escape")
  await expect(modal).toBeVisible()
  await expect.poll(() => focusIn(page, modalSelector)).toBe(true)
  await expectToast(page)
}

test("teknisyen ekranı: toast varken Sheet'te Alt+T / Escape gidiş-dönüşü", async ({ page }) => {
  await login(page, `/technician/orders/${orderId}`, 390)
  const noteTile = page.getByRole("button", { name: "Not", exact: true })
  const sheet = page.getByRole("dialog", { name: "İç not ekle", exact: true })

  // Toast üretmek için gerçek akış: not ekle → "Not eklendi." ve Sheet kapanır.
  await noteTile.click()
  await expect(sheet).toBeVisible()
  await sheet.getByRole("textbox", { name: "Not" }).fill("Toast/modal e2e notu")
  await sheet.getByRole("button", { name: "Notu ekle" }).click()
  await expect(page.locator(TOAST).filter({ hasText: "Not eklendi." })).toBeVisible()
  await expect(sheet).toHaveCount(0)

  await expectToast(page)
  await noteTile.click()
  await expect(sheet).toBeVisible()
  await expectToast(page)

  await expectToastRoundTrip(page, sheet, '[data-slot="sheet-content"]')
  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
})

type Box = { x: number; y: number; width: number; height: number }
const intersects = (a: Box, b: Box) =>
  !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)

test("390px: tam boy alt sayfada toast başlığı ve kapat düğmesini örtmez (#1333)", async ({ page }) => {
  await login(page, `/technician/orders/${orderId}`, 390)
  const noteSheet = page.getByRole("dialog", { name: "İç not ekle", exact: true })
  await page.getByRole("button", { name: "Not", exact: true }).click()
  await expect(noteSheet).toBeVisible()
  await noteSheet.getByRole("textbox", { name: "Not" }).fill("Toast/alt sayfa e2e notu")
  await noteSheet.getByRole("button", { name: "Notu ekle" }).click()
  await expect(page.locator(TOAST).filter({ hasText: "Not eklendi." })).toBeVisible()

  await page.getByRole("button", { name: "Parça Ekle", exact: true }).click()
  const sheet = page.locator('[data-slot="sheet-content"][data-state="open"]')
  await expect(sheet).toBeVisible()
  await expectToast(page)
  // Giriş animasyonu bitsin: kayarken `y` geçici olarak ekranın altından gelir.
  await expect
    .poll(() => sheet.evaluate((el) => el.getAnimations().every((a) => a.playState === "finished")))
    .toBe(true)

  const toast = (await page.locator(TOAST).first().boundingBox())!
  const title = (await sheet.locator('[data-slot="sheet-title"]').boundingBox())!
  const close = (await sheet.locator('[data-slot="sheet-close"]').boundingBox())!
  expect(intersects(toast, title)).toBe(false)
  expect(intersects(toast, close)).toBe(false)
  const sheetBox = (await sheet.boundingBox())!
  expect(sheetBox.y).toBeGreaterThanOrEqual(toast.y + toast.height)
  expect(Math.abs(sheetBox.y - TOAST_TOP_LANE_PX)).toBeLessThanOrEqual(2)
})

test("1440px: alttan açılan Fotoğraf sayfasında toast sağ üste taşınır, alt çubuğu örtmez (#1332)", async ({ page }) => {
  await login(page, `/technician/orders/${orderId}`, 1440)
  const noteSheet = page.getByRole("dialog", { name: "İç not ekle", exact: true })
  await page.getByRole("button", { name: "Not", exact: true }).click()
  await expect(noteSheet).toBeVisible()
  await noteSheet.getByRole("textbox", { name: "Not" }).fill("Toast/alt sayfa masaüstü notu")
  await noteSheet.getByRole("button", { name: "Notu ekle" }).click()
  await expect(page.locator(TOAST).filter({ hasText: "Not eklendi." })).toBeVisible()
  // Not yüzeyi de 1440px'te alt sayfadır: kapanınca toast aşağı dönmeli.
  await expect(noteSheet).toHaveCount(0)
  await expect(page.locator(TOASTER)).toHaveAttribute("data-y-position", "bottom")

  await page.getByRole("button", { name: /^Fotoğraf/ }).click()
  const sheet = page.locator('[data-slot="sheet-content"][data-state="open"][data-side="bottom"]')
  await expect(sheet).toBeVisible()
  await expectToast(page)
  await expect(page.locator(TOASTER)).toHaveAttribute("data-y-position", "top")
  await expect(page.locator(TOASTER)).toHaveAttribute("data-x-position", "right")
  await expect
    .poll(() => sheet.evaluate((el) => el.getAnimations().every((a) => a.playState === "finished")))
    .toBe(true)
  const toast = (await page.locator(TOAST).first().boundingBox())!
  expect(intersects(toast, (await sheet.boundingBox())!)).toBe(false)

  await page.keyboard.press("Escape")
  await expect(sheet).toHaveCount(0)
  await expect(page.locator(TOASTER)).toHaveAttribute("data-y-position", "bottom")
})

const SEARCH_PLACEHOLDER = "Parça no, adı, marka veya OEM ara…"

/** "Parça ekle" formunu açar, serbest bir kalem ekler: gerçek akıştan "eklendi" toast'ı. */
async function addManualPartForToast(page: Page, composer: Locator) {
  await page.getByRole("button", { name: "Parça ekle", exact: true }).first().click()
  await expect(composer).toBeVisible()
  await composer.getByRole("textbox", { name: "Açıklama" }).fill("QA Toast serbest kalem")
  await composer.getByRole("button", { name: "Ekle", exact: true }).click()
  await expect(page.locator(TOAST).first()).toBeVisible()
  await expect(composer).toHaveCount(0)
  await expectToast(page)
}

test("Dialog içindeki Combobox: Alt+T / Escape ve BAK-190 koruması", async ({ page }) => {
  await login(page, `/orders/${orderId}`, 1440)
  const composer = page.getByRole("dialog", { name: "Parça ekle", exact: true })
  await addManualPartForToast(page, composer)

  await page.getByRole("button", { name: "Parça ekle", exact: true }).first().click()
  await expect(composer).toBeVisible()
  await expect(composer).toHaveAttribute("data-slot", "dialog-content")
  await expectToast(page)

  const unit = composer.getByRole("combobox", { name: "Birim" })
  await unit.focus()
  await page.keyboard.press("Enter")
  const popup = page.locator('[data-slot="combobox-content"]')
  await expect(popup).toBeVisible()
  await page.keyboard.type("lit")
  await page.keyboard.press("Enter")
  await expect(popup).toHaveCount(0)
  await expect(unit).toHaveValue("Litre")

  // Popup kapalıyken toast gidiş-dönüşü; odak diyaloğa döner, seçim durur.
  await expectToastRoundTrip(page, composer, '[data-slot="dialog-content"]')
  await expect(unit).toHaveValue("Litre")

  // Popup açıkken ilk Escape yalnız popup'ı kapatır: diyalog açık, seçim korunur.
  await unit.focus()
  await page.keyboard.press("Enter")
  await expect(popup).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(popup).toHaveCount(0)
  await expect(composer).toBeVisible()
  await expect(unit).toHaveValue("Litre")

  // Popup açıkken Alt+T toast'a götürür; Escape toast'tan geri döner.
  await page.keyboard.press("Enter")
  await expect(popup).toBeVisible()
  await expectToast(page)
  await page.keyboard.press("Alt+KeyT")
  await expect.poll(() => focusIn(page, TOASTER)).toBe(true)
  await page.keyboard.press("Escape")
  await expect(composer).toBeVisible()
  await expect.poll(() => focusIn(page, '[data-slot="dialog-content"]')).toBe(true)
  await expect(unit).toHaveValue("Litre")

  // Popup kapalıyken Escape diyaloğu kapatır.
  await page.keyboard.press("Escape")
  await expect(composer).toHaveCount(0)
})

test("iç içe Sheet → AlertDialog: Escape yalnız en üsttekini kapatır", async ({ page }) => {
  await login(page, `/orders/${orderId}`, 390)
  const composer = page.getByRole("dialog", { name: "Parça ekle", exact: true })
  const confirm = page.getByRole("alertdialog", { name: "Bu parça bu araca bağlı değil" })
  await addManualPartForToast(page, composer)

  await page.getByRole("button", { name: "Parça ekle", exact: true }).first().click()
  await expect(composer).toBeVisible()
  await expect(composer).toHaveAttribute("data-slot", "sheet-content")
  await expectToast(page)

  // Stok kartı seçilince "Ekle" araca bağlılık onayını (AlertDialog) Sheet'in üstüne açar.
  await composer.getByRole("button", { name: "Ada göre ara" }).click()
  await composer.getByPlaceholder(SEARCH_PLACEHOLDER).fill("QA Toast Filtre")
  await page.getByRole("option", { name: /QA Toast Filtre/ }).click()
  await expect(composer.getByRole("textbox", { name: "Açıklama" })).toHaveValue("QA Toast Filtre")
  const add = composer.getByRole("button", { name: "Ekle", exact: true })
  await add.focus()
  await page.keyboard.press("Enter")
  await expect(confirm).toBeVisible()
  await expectToast(page)

  // Üstte AlertDialog varken Alt+T → toast, Escape → AlertDialog'a geri.
  await expectToastRoundTrip(page, confirm, '[data-slot="alert-dialog-content"]')

  // Escape yalnız AlertDialog'u kapatır; Sheet ve form değerleri açık kalır.
  // Tetikleyicisiz AlertDialog kapanınca odak BODY'ye düşmez (#1330). Bu akışta
  // "Ekle" gönderim sürerken devre dışı kalır, açılışta odak onda değildir; odak
  // Sheet'in içerik kabına (Sheet içi) döner, "Ekle"ye değil.
  await page.keyboard.press("Escape")
  await expect(confirm).toHaveCount(0)
  await expect(composer).toBeVisible()
  await expect(composer.getByRole("textbox", { name: "Açıklama" })).toHaveValue("QA Toast Filtre")
  await expect.poll(() => focusIn(page, '[data-slot="sheet-content"]')).toBe(true)

  // Sheet'te de toast gidiş-dönüşü çalışır; sonraki Escape Sheet'i kapatır.
  await expectToastRoundTrip(page, composer, '[data-slot="sheet-content"]')
  await page.keyboard.press("Escape")
  await expect(composer).toHaveCount(0)
})
