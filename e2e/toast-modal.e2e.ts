import { expect, test, type Page } from "@playwright/test"

import { TOAST_HOTKEY_HINT } from "../src/components/ui/toast-layer"

const TOASTER = "[data-sonner-toaster]"
const HINT = '[data-slot="toast-hotkey-hint"]'
const KBD_PILL = '[data-slot="toast-hotkey-kbd"]'

type Box = { x: number; y: number; width: number; height: number }

function intersects(a: Box, b: Box) {
  return !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
}

async function box(page: Page, selector: string): Promise<Box> {
  const found = await page.locator(selector).first().boundingBox()
  expect(found).not.toBeNull()
  return found!
}

test.use({ permissions: ["clipboard-read", "clipboard-write"] })

async function openAccount(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto("/api/auth/dev-login?redirect=/settings/account")
}

async function showToast(page: Page) {
  await page.getByRole("button", { name: "Kopyala", exact: true }).click()
  await expect(page.locator("[data-sonner-toast]").first()).toBeVisible()
}

/** Toast 4 sn yaşar; fareyi üstüne koymak sonner zamanlayıcısını duraklatır. */
async function holdToast(page: Page) {
  await page.locator("[data-sonner-toast]").first().hover()
}

async function openPalette(page: Page) {
  await page.keyboard.press("Control+k")
  const dialog = page.getByRole("dialog", { name: "Genel arama" })
  await expect(dialog).toBeVisible()
  return dialog
}

async function toastThenModal(page: Page, width: number) {
  await openAccount(page, width)
  await showToast(page)
  const dialog = await openPalette(page)
  await holdToast(page)
  await expect(page.locator("[data-sonner-toast]").first()).toBeVisible()
  return dialog
}

test("Alt+T toast'a götürür, Escape diyaloğa döndürür, odak diyalogdan kaçmaz", async ({ page }) => {
  const dialog = await toastThenModal(page, 1440)
  await page.keyboard.press("Alt+KeyT")
  await expect.poll(() => page.evaluate((sel) => document.activeElement?.closest(sel) != null, TOASTER)).toBe(true)
  // Odak önce toaster'a iner; ilk Tab toast'ın kendisine, ikincisi kapatma düğmesine.
  await page.keyboard.press("Tab")
  await expect(page.locator("[data-sonner-toast]").first()).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "Bildirimi kapat" }).first()).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-slot="dialog-content"]') != null)).toBe(true)
  const insideDialog = () => page.evaluate(() => document.activeElement?.closest('[data-slot="dialog-content"]') != null)
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press("Tab")
    expect(await insideDialog()).toBe(true)
  }
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Shift+Tab")
    expect(await insideDialog()).toBe(true)
  }
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
})

test("kısayol ipucu yalnız diyalog ve toast birlikteyken doludur", async ({ page }) => {
  const dialog = await toastThenModal(page, 1440)
  await expect(page.locator(HINT)).toHaveText(TOAST_HOTKEY_HINT)
  await expect(page.locator(HINT)).toHaveAttribute("aria-live", "polite")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(page.locator(HINT)).toHaveText("")
})

for (const width of [390, 768, 1023, 1440]) {
  test(`toast yerleşimi ${width}px`, async ({ page }) => {
    const dialog = await toastThenModal(page, width)
    const toaster = page.locator(TOASTER)
    await expect(toaster).toHaveAttribute("data-y-position", width === 1440 ? "bottom" : "top")
    if (width === 768) {
      const action = await dialog.getByRole("button", { name: "Kayıtlarda ara", exact: true }).boundingBox()
      const toast = await page.locator("[data-sonner-toast]").first().boundingBox()
      expect(action).not.toBeNull()
      expect(toast).not.toBeNull()
      const apart =
        toast!.y + toast!.height <= action!.y ||
        action!.y + action!.height <= toast!.y ||
        toast!.x + toast!.width <= action!.x ||
        action!.x + action!.width <= toast!.x
      expect(apart).toBe(true)
      if (await page.evaluate(() => matchMedia("(pointer: fine)").matches)) {
        const pill = await box(page, KBD_PILL)
        expect(pill.x + pill.width).toBeLessThanOrEqual(width)
        expect(intersects(pill, toast!)).toBe(false)
      }
    }
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await showToast(page)
    await expect(toaster).toHaveAttribute("data-y-position", "bottom")
  })
}

async function expectHitArea(page: Page) {
  const close = page.getByRole("button", { name: "Bildirimi kapat" }).first()
  await expect(close).toBeVisible()
  // Giriş animasyonu bitene kadar toast ekran dışında kalabilir: konum oturana dek bekle.
  const settled = () => close.evaluate((el) => {
    const first = el.getBoundingClientRect().top
    return new Promise<boolean>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(el.getBoundingClientRect().top === first && first >= 0))))
  })
  await expect.poll(settled).toBe(true)
  const geometry = await close.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    const before = getComputedStyle(el, "::before")
    return {
      rect: { width: rect.width, height: rect.height },
      left: rect.left + el.clientLeft + parseFloat(before.left),
      top: rect.top + el.clientTop + parseFloat(before.top),
      width: parseFloat(before.width),
      height: parseFloat(before.height),
    }
  })
  expect(geometry.rect.width).toBe(20)
  expect(geometry.rect.height).toBe(20)
  expect(geometry.width).toBe(44)
  expect(geometry.height).toBe(44)
  const points = [
    [geometry.left + 1, geometry.top + 1],
    [geometry.left + geometry.width - 1, geometry.top + 1],
    [geometry.left + 1, geometry.top + geometry.height - 1],
    [geometry.left + geometry.width - 1, geometry.top + geometry.height - 1],
  ]
  for (const [x, y] of points) {
    expect(x).toBeGreaterThanOrEqual(0)
    expect(y).toBeGreaterThanOrEqual(0)
    const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("[data-close-button]") != null, [x, y])
    expect(hit).toBe(true)
  }
}

test("telefonda kapatma düğmesinin 44px dokunma alanı (diyalog açık ve kapalı)", async ({ page }) => {
  const dialog = await toastThenModal(page, 390)
  await expectHitArea(page)
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await showToast(page)
  await holdToast(page)
  await expectHitArea(page)
})

test("1440px: Alt+T hapı toast'ın yanında görünür, Escape ile kaybolur, kutular çakışmaz (#1318)", async ({ page }) => {
  const dialog = await toastThenModal(page, 1440)
  await expect(page.locator(KBD_PILL)).toBeVisible()
  await expect(page.locator(KBD_PILL)).toHaveAttribute("aria-hidden", "true")
  const pill = await box(page, KBD_PILL)
  expect(intersects(pill, await box(page, "[data-sonner-toast]"))).toBe(false)
  expect(intersects(pill, (await dialog.boundingBox())!)).toBe(false)
  expect(pill.x + pill.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await expect(page.locator(KBD_PILL)).toHaveCount(0)
})

test("duyuru modal oturumu başına bir kez: toast ölünce susar, yeniden açılışta tekrar (#1318)", async ({ page }) => {
  const dialog = await toastThenModal(page, 1440)
  await expect(page.locator(HINT)).toHaveText(TOAST_HOTKEY_HINT)
  // İlk toast ölünce evre harcanır (oturum sürerken metin boşalır, yeniden dolmaz).
  await page.mouse.move(0, 0)
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 10_000 })
  await expect(page.locator(HINT)).toHaveText("")
  await page.keyboard.press("Escape")
  await expect(dialog).toHaveCount(0)
  await showToast(page)
  await openPalette(page)
  await expect(page.locator(HINT)).toHaveText(TOAST_HOTKEY_HINT)
})

for (const width of [390, 620]) {
  test(`${width}px: toast palet arama kutusuyla çakışmaz (#1318)`, async ({ page }) => {
    const dialog = await toastThenModal(page, width)
    const search = dialog.getByRole("combobox").first()
    await expect(search).toBeVisible()
    const toast = await box(page, "[data-sonner-toast]")
    expect(intersects(toast, (await search.boundingBox())!)).toBe(false)
    const panel = (await dialog.boundingBox())!
    expect(panel.y + panel.height).toBeLessThanOrEqual(900)
    await expect(page.locator(KBD_PILL)).toHaveCount(0) // hap ≥720px'te; altında sağdan taşardı
  })
}

for (const height of [844, 667]) {
  test(`uzun ve açıklamalı toast 390x${height}'de paletin arama kutusunu örtmez (#1334)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height })
    await page.goto("/api/auth/dev-login?redirect=/settings/account")
    await showToast(page)
    const dialog = await openPalette(page)
    // `toast` API'si pencerede yok: kopyalama toast'ının başlığı uzatılıp açıklama eklenir;
    // kırpma kuralı DOM'daki metin uzunluğundan bağımsız olarak yüksekliği sınırlamalı.
    // Fare toast'ın üstünde OLMAMALI (#1457): üstündeyken sonner yığını açar
    // (`data-expanded="true"`), kırpma kalkar ve yükseklik ilk ölçülen 34px'e sabitlenir;
    // enjekte metin ölçüme hiç yansımaz. Toast 4 sn yaşar, ölçüm bu pencerede biter.
    await page.mouse.move(195, height - 20)
    await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("[data-sonner-toast] [data-title]")
      if (el) el.textContent = "Uzun bir hata metni ".repeat(12)
      const toast = document.querySelector("[data-sonner-toast]")
      if (toast && !toast.querySelector("[data-description]")) {
        const d = document.createElement("div")
        d.setAttribute("data-description", "")
        d.textContent = "Ayrıntı açıklaması ".repeat(12)
        toast.querySelector("[data-content]")?.appendChild(d)
      }
    })
    // Giriş animasyonu (~400 ms, translateY −22 → 12 px) bitmeden ölçülürse toast ve
    // kapatma düğmesi geçici olarak ekranın üstünde görünür: yerleşimi önce bekle.
    await expect(page.locator('[data-sonner-toast][data-mounted="true"]')).toHaveCount(1)
    await expect
      .poll(() => page.locator("[data-sonner-toast]").first().evaluate((el) => el.getAnimations().every((a) => a.playState === "finished")))
      .toBe(true)
    const toastLoc = page.locator("[data-sonner-toast]").first()
    await expect(toastLoc).toHaveAttribute("data-expanded", "false")
    const toastBox = await box(page, "[data-sonner-toast]")
    const searchBox = (await dialog.getByRole("combobox").boundingBox())!
    await expect(dialog).toBeVisible()
    // Enjeksiyon sessizce etkisiz kalırsa (tek satırlık toast) test düşmeli (#1457):
    // metin gerçekten uzun (kırpılmamış ≥ 3 satır) ve toast tek satırdan yüksek olmalı.
    const measured = await toastLoc.evaluate((el) => {
      const content = el.querySelector<HTMLElement>("[data-content]")!
      const title = el.querySelector<HTMLElement>("[data-title]")!
      const desc = el.querySelector<HTMLElement>("[data-description]")!
      return {
        titleClient: title.clientHeight,
        titleScroll: title.scrollHeight,
        descClient: desc.clientHeight,
        descScroll: desc.scrollHeight,
        contentClient: content.clientHeight,
        lineClamp: getComputedStyle(title).webkitLineClamp,
      }
    })
    expect(measured.titleScroll).toBeGreaterThan(40) // kırpılmamış başlık ≥ 3 satır
    expect(toastBox.height).toBeGreaterThan(50) // tek satırlık toast ≈ 34px
    // Kırpma tutuyor: başlık ≤ 2 satır, açıklama 1 satır, içerik ≤ 70px.
    expect(measured.lineClamp).toBe("2")
    expect(measured.titleClient).toBeLessThanOrEqual(40)
    expect(measured.descClient).toBeLessThanOrEqual(20)
    expect(measured.contentClient).toBeLessThanOrEqual(70)
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(searchBox.y)
    expect(intersects(toastBox, searchBox)).toBe(false)
    // Kırpma kapatma düğmesini ve 44px dokunma alanını kesmemeli (#1289).
    const closeBox = await box(page, "[data-sonner-toast] [data-close-button]")
    const cx = closeBox.x + closeBox.width / 2
    const cy = closeBox.y + closeBox.height / 2
    expect(closeBox.x).toBeGreaterThanOrEqual(0)
    expect(closeBox.y).toBeGreaterThanOrEqual(0)
    for (const [dx, dy] of [[0, 0], [-8, -8], [8, 8], [-8, 8], [8, -8]]) {
      const hit = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest("[data-close-button]") != null,
        [cx + dx, cy + dy]
      )
      expect(hit).toBe(true)
    }
  })
}

test("390px: üç toast, palet açık — tek toast görünür, şerit toplanmış ve genişletilmiş hâlde tutar (#1454)", async ({ page }) => {
  await openAccount(page, 390)
  // Modal kapalıyken üç toast: palet açılınca üst şeride taşınıp teke inmeli.
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Kopyala", exact: true }).click()
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(3, { timeout: 1500 })
  const dialog = await openPalette(page)
  const toasts = page.locator("[data-sonner-toast]")
  await expect(page.locator('[data-sonner-toast][data-visible="true"]')).toHaveCount(1, { timeout: 1500 })
  await expect(page.locator('[data-sonner-toast][data-visible="false"]')).toHaveCount(2, { timeout: 1500 })
  // Fare toast'ın üstünde değil (#1457): önce toplanmış hâl. Giriş/yerleşim animasyonları bitsin.
  await expect
    .poll(() => toasts.evaluateAll((els) => els.every((el) => el.getAnimations().every((a) => a.playState === "finished"))))
    .toBe(true)
  const visible = page.locator('[data-sonner-toast][data-visible="true"]')
  await expect(visible).toHaveAttribute("data-expanded", "false")
  const search = (await dialog.getByRole("combobox").boundingBox())!
  const collapsed = (await visible.boundingBox())!
  expect(collapsed.y + collapsed.height).toBeLessThanOrEqual(100)
  expect(collapsed.y + collapsed.height).toBeLessThanOrEqual(search.y)
  expect(intersects(collapsed, search)).toBe(false)
  // Genişletilmiş hâl (fare/odak): görünür toast yine şeridi aşmamalı.
  await visible.hover()
  await expect(visible).toHaveAttribute("data-expanded", "true")
  // Genişletilmiş yığında `transform` geçişi bitmeyebilir; bu yüzden yerleşim ~1 sn boyunca
  // örneklenir: her örnekte alt kenar şeritte, arama kutusuyla kesişme yok.
  for (let i = 0; i < 10; i++) {
    const expanded = (await visible.boundingBox())!
    expect(expanded.y + expanded.height).toBeLessThanOrEqual(100)
    expect(intersects(expanded, search)).toBe(false)
    await page.waitForTimeout(100)
  }
  await expect(page.locator('[data-sonner-toast][data-visible="true"]')).toHaveCount(1, { timeout: 1500 })
  // Alt+T köprüsü tek görünür toast'la da odağı toast'a götürür.
  await page.keyboard.press("Alt+KeyT")
  await expect.poll(() => page.evaluate((sel) => document.activeElement?.closest(sel) != null, TOASTER)).toBe(true)
})
