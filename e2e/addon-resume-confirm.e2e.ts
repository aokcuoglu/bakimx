import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { salesE2EPrisma as prisma } from "./helpers/sales-e2e-fixture"
import { addonKeyFeatures } from "../src/lib/billing/addon-paid"
import { ADDON_CANCEL_ERRORS } from "../src/lib/billing/addon-cancellation"

/**
 * #1219: Paketler satırındaki "İptali geri al" tek tıkla yazmaz; ücret etkisini
 * söyleyen onay penceresinden geçer. "Vazgeç" kaydı değiştirmez, onay geri alır;
 * ret diyalogda kalıcı uyarıdır, satır diyalog kapanınca yenilenir.
 */

type Seed = { key: "vinLookup" | "multiBranch"; quantity: number; extraBranchSlots?: number }

async function seedWorkshop({ key, quantity, extraBranchSlots = 0 }: Seed) {
  const id = randomUUID().slice(0, 8)
  const email = `addon-resume-${id}@example.test`
  const periodEnd = new Date(Date.now() + 20 * 86_400_000)
  const workshop = await prisma.workshop.create({
    data: {
      loginCode: `ar-${id}`,
      name: "QA Ek Özellik Geri Alma",
      phone: "05550000000",
      city: "İstanbul",
      address: "QA adresi",
      approvalStatus: "approved",
      subscriptionStatus: "active",
      planTier: "pro",
      billingCycle: "monthly",
      currentPeriodEnd: periodEnd,
      paidAddons: [key],
      addons: addonKeyFeatures([key]),
      extraBranchSlots,
      paidBranchSlots: extraBranchSlots,
      addonCancellations: [
        { key, quantity, effectiveAt: periodEnd.toISOString(), requestedAt: new Date().toISOString(), requestedByUserId: null },
      ],
      onboardingProfile: { status: "completed" },
      settings: { create: {} },
      users: { create: { email, password: "disabled-qa-password", role: "owner", firstName: "QA" } },
    },
  })
  return { workshop, email, periodEnd }
}

async function cleanup(workshopId: string) {
  await prisma.auditLog.deleteMany({ where: { workshopId } })
  await prisma.billingOrder.deleteMany({ where: { workshopId } })
  await prisma.user.deleteMany({ where: { workshopId } })
  await prisma.workshopSettings.deleteMany({ where: { workshopId } })
  await prisma.workshop.delete({ where: { id: workshopId } })
}

async function activeElementId(page: Page) {
  return page.evaluate(() => document.activeElement?.id ?? null)
}

async function pendingKeys(workshopId: string): Promise<string[]> {
  const row = await prisma.workshop.findUniqueOrThrow({ where: { id: workshopId }, select: { addonCancellations: true } })
  const list = Array.isArray(row.addonCancellations) ? row.addonCancellations : []
  return list.map((entry) => (entry as { key: string }).key)
}

async function waitForDialogsClosed(page: Page) {
  // Radix kapanış animasyonu (~400 ms) bitmeden sayılan diyalog yanlış alarm verir.
  await page.waitForTimeout(400)
  await expect(page.getByRole("alertdialog")).toHaveCount(0)
}

test("VIN iptalini geri almak ücret onayından geçer (#1219)", async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  const { workshop, email } = await seedWorkshop({ key: "vinLookup", quantity: 1 })
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`/api/auth/dev-login?email=${encodeURIComponent(email)}&redirect=/settings/plans`)
    const row = page.locator("#ayarlar-ek-ozellik-vinLookup")
    await expect(row.getByText("İptal edilecek", { exact: true })).toBeVisible()
    const resume = row.getByRole("button", { name: /İptali geri al/ })

    // Açmak yazmaz; onay ücret etkisini söyler.
    await resume.click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText("yenilemeye dahil edilir ve ücretlendirilir")
    await expect(dialog).toContainText("Şimdi ödeme alınmaz")
    expect(await pendingKeys(workshop.id)).toEqual(["vinLookup"])
    await page.screenshot({ path: testInfo.outputPath("addon-resume-desktop.png"), animations: "disabled" })

    // Vazgeç kaydı değiştirmez; odak tetikleyiciye döner.
    await dialog.getByRole("button", { name: "Vazgeç" }).click()
    await waitForDialogsClosed(page)
    await expect(resume).toBeFocused()
    expect(await pendingKeys(workshop.id)).toEqual(["vinLookup"])

    // Telefonda pencere taşmaz.
    await page.setViewportSize({ width: 390, height: 844 })
    await resume.click()
    await expect(page.getByRole("alertdialog")).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.screenshot({ path: testInfo.outputPath("addon-resume-mobile.png"), animations: "disabled" })

    // Onay geri alır: rozet kalkar, kayıt boşalır, odak satıra döner.
    await page.getByRole("alertdialog").getByRole("button", { name: "İptali geri al" }).click()
    await expect(page.getByText("İptal geri alındı", { exact: false })).toBeVisible()
    await waitForDialogsClosed(page)
    await expect(row.getByText("İptal edilecek", { exact: true })).toHaveCount(0)
    await expect(row.getByRole("button", { name: /İptali geri al/ })).toHaveCount(0)
    expect(await pendingKeys(workshop.id)).toEqual([])
    await expect(row).toBeFocused()
    // Yenileme bitti: "İptal et" yeniden kullanılabilir (tetikleyici kapalı kalmaz).
    await expect(row.getByRole("button", { name: /İptal et/ })).toBeEnabled()
  } finally {
    await cleanup(workshop.id)
  }
})

test("ek şube hakkı iptali (2 adet) onayla geri alınır, satır eylemi sökülse de odak satıra gider (#1219)", async ({ page }) => {
  test.setTimeout(90_000)
  const { workshop, email } = await seedWorkshop({ key: "multiBranch", quantity: 2, extraBranchSlots: 2 })
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`/api/auth/dev-login?email=${encodeURIComponent(email)}&redirect=/settings/plans`)
    const row = page.locator("#ayarlar-ek-ozellik-multiBranch")
    await expect(row.getByText("İptal edilecek", { exact: true })).toBeVisible()
    await row.getByRole("button", { name: /İptali geri al/ }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toContainText("Ek şube hakkı iptali geri alınsın mı?")
    await expect(dialog).toContainText("2 ek şube hakkının iptali geri alınacak. Bu haklar")
    await expect(dialog).toContainText("Şimdi ödeme alınmaz")
    expect(await pendingKeys(workshop.id)).toEqual(["multiBranch"])

    await dialog.getByRole("button", { name: "İptali geri al" }).click()
    await expect(page.getByText("İptal geri alındı", { exact: false })).toBeVisible()
    await waitForDialogsClosed(page)
    await expect(row.getByText("İptal edilecek", { exact: true })).toHaveCount(0)
    await expect(row.getByRole("button", { name: /İptali geri al/ })).toHaveCount(0)
    expect(await pendingKeys(workshop.id)).toEqual([])
    await expect.poll(() => activeElementId(page)).toBe("ayarlar-ek-ozellik-multiBranch")
  } finally {
    await cleanup(workshop.id)
  }
})

test("ret diyalogda kalıcı uyarıdır, tost yoktur; kapanınca satır yenilenir (#1219)", async ({ page }) => {
  test.setTimeout(90_000)
  const { workshop, email, periodEnd } = await seedWorkshop({ key: "vinLookup", quantity: 1 })
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`/api/auth/dev-login?email=${encodeURIComponent(email)}&redirect=/settings/plans`)
    const row = page.locator("#ayarlar-ek-ozellik-vinLookup")
    await row.getByRole("button", { name: /İptali geri al/ }).click()
    const dialog = page.getByRole("alertdialog")
    await expect(dialog).toBeVisible()

    // Sayfa açıkken dönem uzadı: sunucu geri almayı reddeder.
    await prisma.workshop.update({
      where: { id: workshop.id },
      data: { currentPeriodEnd: new Date(periodEnd.getTime() + 30 * 86_400_000) },
    })
    await dialog.getByRole("button", { name: "İptali geri al" }).click()
    await expect(dialog.getByRole("alert")).toContainText(ADDON_CANCEL_ERRORS.period_extended)
    await expect(dialog).toBeVisible()
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
    expect(await pendingKeys(workshop.id)).toEqual(["vinLookup"])

    // Kapanınca satır yenilenir: geri alınamayan iptalde düğme kalkar, rozet kalır; odak satırda.
    await dialog.getByRole("button", { name: "Vazgeç" }).click()
    await waitForDialogsClosed(page)
    await expect(row.getByRole("button", { name: /İptali geri al/ })).toHaveCount(0)
    await expect(row.getByText("İptal edilecek", { exact: true })).toBeVisible()
    await expect(row).toBeFocused()
  } finally {
    await cleanup(workshop.id)
  }
})

test.afterAll(async () => { await prisma.$disconnect() })
