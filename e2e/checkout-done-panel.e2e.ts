// #1312: sipariş sonrası DonePanel / CardPaymentPanel, server action'daki
// `revalidatePath` yüzünden /checkout yeniden çizilince kayboluyordu. Kaynak
// taraması `src/lib/billing/checkout-done-panel-contract.test.ts`te; bu dosya
// davranışı uçtan uca doğrular. Tek kullanımlık, açık bir DATABASE_URL ister.
import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { Pool } from "pg"

const db = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) })

test.beforeAll(() => {
  const url = process.env.DATABASE_URL
  const host = url ? new URL(url).hostname : ""
  if (process.env.NODE_ENV === "production" || !url || !["localhost", "127.0.0.1"].includes(host)) {
    throw new Error("Explicit non-production database required")
  }
})

test.afterAll(async () => {
  await db.$disconnect()
})

async function seedWorkshop(key: string) {
  const email = `checkout-done-${key}@example.test`
  const workshop = await db.workshop.create({
    data: {
      loginCode: `cdp-${key}`,
      name: "QA Checkout Paneli",
      phone: "05550000000",
      city: "İstanbul",
      address: "QA adresi",
      approvalStatus: "approved",
      subscriptionStatus: "active",
      planTier: "pro",
      billingCycle: "monthly",
      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
      onboardingProfile: { status: "completed" },
      settings: { create: {} },
      users: { create: [{ email, password: "disabled-qa-password", role: "owner", firstName: "QA" }] },
    },
  })
  return { workshop, email }
}

async function cleanupWorkshop(id: string) {
  await db.auditLog.deleteMany({ where: { workshopId: id } })
  await db.billingOrder.deleteMany({ where: { workshopId: id } })
  await db.user.deleteMany({ where: { workshopId: id } })
  await db.workshopSettings.deleteMany({ where: { workshopId: id } })
  await db.workshop.delete({ where: { id } })
}

const viewports = [
  { name: "390", width: 390, height: 844 },
  { name: "1440", width: 1440, height: 900 },
]

for (const vp of viewports) {
  for (const method of ["havale", "card"] as const) {
    test(`checkout ${method} paneli ${vp.name}px'te sipariş sonrası kalıcı`, async ({ page }) => {
      test.setTimeout(90_000)
      const key = randomUUID().slice(0, 8)
      const { workshop, email } = await seedWorkshop(key)
      try {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await page.goto(`/api/auth/dev-login?email=${encodeURIComponent(email)}&redirect=${encodeURIComponent("/checkout?cycle=monthly")}`)
        await expect(page).toHaveURL(/\/checkout\?cycle=monthly$/)
        await expect(page.getByRole("heading", { name: "Fatura bilgisi" })).toBeVisible()
        await page.getByLabel("Vergi / TC no").fill(String(Math.floor(1_000_000_000 + Math.random() * 8_999_999_999)))
        await page.getByRole("button", { name: "Devam" }).click()
        await expect(page.getByRole("heading", { name: "Özet" })).toBeVisible()

        if (method === "havale") await page.getByRole("radio", { name: "Havale/EFT" }).click()

        const navigations: string[] = []
        page.on("framenavigated", (frame) => {
          if (frame === page.mainFrame()) navigations.push(frame.url())
        })
        await page.getByRole("button", { name: method === "havale" ? "Siparişi oluştur" : "Ödemeye geç" }).click()

        const panel = method === "havale"
          ? page.getByRole("heading", { name: "Siparişiniz alındı" })
          : page.getByRole("heading", { name: "Kart ile ödeme" })
        await expect(panel).toBeVisible()
        if (method === "havale") await expect(page.getByText("Havale / EFT ile ödeme")).toBeVisible()
        const cardReference = page.locator('form[action="/api/payments/tami/initiate"] input[name="reference"]')
        if (method === "card") await expect(cardReference).toHaveCount(1)

        // Yeniden çizim (#1312) gecikmeli gelir; panel ≥5 sn ayakta kalmalı.
        for (let i = 0; i < 11; i++) {
          await page.waitForTimeout(500)
          await expect(panel).toBeVisible()
          expect(new URL(page.url()).pathname).toBe("/checkout")
          await expect(page.getByRole("heading", { name: "Özet" })).toHaveCount(0)
        }
        expect(navigations).toEqual([])

        const orders = await db.billingOrder.findMany({ where: { workshopId: workshop.id } })
        expect(orders).toHaveLength(1)
        expect(orders[0]).toMatchObject({ status: "pending_payment", method, billingCycle: "monthly", type: "renewal" })
        if (method === "havale") await expect(page.getByText(orders[0].reference).first()).toBeVisible()
        else await expect(cardReference).toHaveValue(orders[0].reference)

        if (vp.width === 390) {
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
        }
      } finally {
        await cleanupWorkshop(workshop.id)
      }
    })
  }
}
