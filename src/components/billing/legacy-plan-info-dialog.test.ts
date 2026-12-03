import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { LegacyPlanInfoContent } from "./legacy-plan-info-dialog"
import {
  LEGACY_BRANCH_NOTE_CLOSES,
  LEGACY_BRANCH_NOTE_CLOSES_NO_BRANCHES,
  LEGACY_BRANCH_NOTE_KEEPS,
  LEGACY_CLOSING_ADDONS_EMPTY,
  LEGACY_NO_REFUND_NOTE,
  legacyPlanManageInfo,
} from "@/lib/billing/legacy-plan-notice"
import { formatTrLongDate } from "@/lib/format-date"

const NOW = new Date("2026-12-03T09:00:00.000Z")
const PERIOD_END = new Date("2027-03-01T09:00:00.000Z")
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8")

function render(addons: string[], props: { branchesUsed?: number; referralDiscountBps?: number } = {}) {
  const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: PERIOD_END, addons, now: NOW })!
  return renderToStaticMarkup(createElement(LegacyPlanInfoContent, { planName: "Paket + ek özellikler", info, ...props })).replaceAll("&#x27;", "'")
}

test("bilgi gövdesi dönem sonunu, Servis Paketi fiyatını, koltuk değişimini ve kapanacak ek özellikleri gösterir (#1406)", () => {
  const html = render([], { branchesUsed: 2 })
  expect(html).toContain(formatTrLongDate(PERIOD_END))
  expect(html).toContain(`Mevcut paketiniz ${formatTrLongDate(PERIOD_END)} tarihine kadar sürer.`)
  expect(html).toContain("Paket + ek özellikler")
  expect(html).toContain("₺1.499")
  expect(html).toContain("₺14.990")
  expect(html).toContain("15 → 5 kullanıcı")
  for (const name of ["Şaseden parça", "Çoklu şube"]) expect(html).toContain(name)
  expect(html).toContain("₺399")
  expect(html).toContain("ek şube başına")
  expect(html).not.toContain("e-Fatura")
  expect(html).not.toContain("AI danışmanı")
  expect(html).toContain(LEGACY_BRANCH_NOTE_CLOSES)
  expect(html).toContain(LEGACY_NO_REFUND_NOTE)
})

test("ek şubesi olmayan hesapta şube notu kısalır; Çoklu şube tanımlıysa şubeler değişmez", () => {
  expect(render([], { branchesUsed: 0 })).toContain(LEGACY_BRANCH_NOTE_CLOSES_NO_BRANCHES)
  expect(render([], { branchesUsed: 0 })).not.toContain(LEGACY_BRANCH_NOTE_CLOSES)
  expect(render(["multiBranch"], { branchesUsed: 3 })).toContain(LEGACY_BRANCH_NOTE_KEEPS)
})

test("kapanacak ek özellik yoksa boş durum metni çıkar", () => {
  const html = render(["vinLookup", "partsCatalog", "ocrIntake", "multiBranch"])
  expect(html).toContain(LEGACY_CLOSING_ADDONS_EMPTY)
  expect(html).not.toContain("Şaseden parça")
})

test("davet indirimi Servis Paketi fiyatına uygulanır", () => {
  const html = render([], { referralDiscountBps: 1000 })
  expect(html).not.toContain("₺1.499/ay")
  expect(html).toContain("₺1.349,10")
})

test("pencere yalnız bilgi: onay, fatura alanı ve dönem seçimi yok; plan yöneticisi bilgi durumunu kullanır", () => {
  const dialog = read("src/components/billing/legacy-plan-info-dialog.tsx")
  for (const banned of ["Onayla", "onConfirm", "<Input", "ToggleGroup", "showCloseButton={false}"]) {
    expect({ banned, found: dialog.includes(banned) }).toEqual({ banned, found: false })
  }
  expect(dialog).toContain("formatTrLongDate(")
  expect(dialog).toContain("<DialogClose asChild>")
  const manager = read("src/components/billing/billing-plan-manager.tsx")
  expect(manager).toContain("legacyPlanManageInfo(")
  expect(manager).toContain("<LegacyPlanInfoDialog")
  expect(read("src/app/(app)/settings/plans/page.tsx")).toContain("workshopAddons={workshop.addons}")
})

test("koltuk kullanımı yeni hakkı aşıyorsa uyarı ve Üyeler bağlantısı çıkar (#1432)", () => {
  const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: PERIOD_END, addons: [], now: NOW })!
  const html = renderToStaticMarkup(
    createElement(LegacyPlanInfoContent, { planName: "Paket", info, seatUsage: { activeUsers: 7, pendingInvites: 1 } }),
  ).replaceAll("&#x27;", "'")
  expect(html).toContain("Kullanıcı hakkı aşılıyor")
  expect(html).toContain("Şu an 8 kullanıcı hakkı kullanılıyor (aktif kullanıcılar ve bekleyen davetler). Servis Paketi 5 kullanıcıyla gelir.")
  expect(html).toContain("2 kullanıcı pasifleşir, en yeni 1 bekleyen davet iptal edilir")
  expect(html).toContain("Kimin açık kalacağını satın almadan önce Üyeler sayfasından düzenleyebilirsiniz.")
  expect(html).toContain("Üyeler sayfasına git")
  expect(html).toContain('href="/settings/members-and-teams/members"')
})

test("koltuk kullanımı sınırdaysa ya da verilmediyse uyarı çizilmez (#1432)", () => {
  const info = legacyPlanManageInfo({ ownedTier: "premium", currentPeriodEnd: PERIOD_END, addons: [], now: NOW })!
  const at = renderToStaticMarkup(
    createElement(LegacyPlanInfoContent, { planName: "Paket", info, seatUsage: { activeUsers: 4, pendingInvites: 1 } }),
  )
  expect(at).not.toContain("Kullanıcı hakkı aşılıyor")
  expect(render([])).not.toContain("Kullanıcı hakkı aşılıyor")
})

test("kapanacak ek özellik satırı telefonda fiyatı adın altına dizer (#1433)", () => {
  const html = render([])
  expect(html).toContain("flex flex-col")
  expect(html).toContain("sm:flex-row")
  expect(html).toContain("sm:shrink-0")
})
