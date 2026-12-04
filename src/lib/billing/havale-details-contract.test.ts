import { afterEach, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { HavaleDetails, groupIban } from "@/components/billing/havale-details"
import { getHavaleInstructions, isHavaleConfigured, type HavaleInfo } from "./provider"

// #1326: kilitli /checkout bekleyen havale kartı DonePanel ile aynı kutuyu ve kaynağı kullanır.
const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")
const ENV_KEYS = ["BILLING_HAVALE_IBAN", "BILLING_HAVALE_BANK", "BILLING_HAVALE_ACCOUNT_TITLE"] as const
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]
    else process.env[k] = saved[k]
  }
})

test("yapılandırılmamış havale bilgisi bozulmaz ve ayırt edilir", () => {
  for (const k of ENV_KEYS) delete process.env[k]
  const info = getHavaleInstructions()
  expect(info.iban).toBe("—")
  expect(info.bank).toBe("—")
  expect(isHavaleConfigured(info)).toBe(false)
})

test("yapılandırılmış havale bilgisi env'den gelir", () => {
  process.env.BILLING_HAVALE_IBAN = "TR000000000000000000000000"
  expect(isHavaleConfigured(getHavaleInstructions())).toBe(true)
})

const render = (havale: HavaleInfo) =>
  renderToStaticMarkup(createElement(HavaleDetails, { havale, reference: "BX-ABC12", amountMinor: 149900 }))

test("yapılandırılmış: IBAN (4'lü gruplu), banka, alıcı, referans ve iki kopyalama düğmesi; destek satırı yok", () => {
  const html = render({ iban: "TR120006100000001234567890", bank: "QA Bankası", accountTitle: "BakımX QA" })
  expect(html).toContain("TR12 0006 1000 0000 1234 5678 90")
  expect(html).toContain("QA Bankası")
  expect(html).toContain("BakımX QA")
  expect(html).toContain("BX-ABC12")
  expect(html).toContain('aria-label="IBAN&#x27;ı kopyala"')
  expect(html).toContain('aria-label="Açıklamayı kopyala"')
  expect(html).not.toContain("destek ekibimizle")
})

test("yapılandırılmamış: IBAN kopyalama yok, destek satırı var; tutar ve referans görünür", () => {
  const html = render({ iban: "—", bank: "—", accountTitle: "BakımX" })
  expect(html).not.toContain("IBAN&#x27;ı kopyala")
  expect(html).toContain("destek ekibimizle iletişime geçin")
  expect(html).toContain('href="/contact-us"')
  expect(html).toContain("BX-ABC12")
  expect(html).toContain('aria-label="Açıklamayı kopyala"')
  expect(html).not.toContain("Banka:")
})

test("groupIban boşlukları normalleştirip 4'lü gruplar", () => {
  expect(groupIban("TR12 0006 1000 0000 1234 5678 90")).toBe("TR12 0006 1000 0000 1234 5678 90")
  expect(groupIban("TR120006100000001234567890")).toBe("TR12 0006 1000 0000 1234 5678 90")
})

test("DonePanel ve kilitli havale kartı aynı bileşeni kullanır; kart varyantı değişmez", () => {
  expect(read("src/components/billing/purchase-wizard.tsx")).toContain("<HavaleDetails")
  const page = read("src/app/checkout/page.tsx")
  const locked = page.slice(page.indexOf("if (pendingOrder && planLocked)"))
  const block = locked.slice(locked.indexOf("{!isCard && ("), locked.indexOf("{isCard && ("))
  expect(block).toContain("<HavaleDetails havale={HAVALE}")
  expect(page).toContain("Ödemeye devam et")
  expect(page).toContain("Başlattığınız kart ödemesi henüz tamamlanmadı")
})

// #1351: paket yönetimi ve ek özellik diyaloğu da HavaleDetails'i kullanır; eski havale-instructions yok.
test("paket yönetimi ve ek özellik diyaloğu HavaleDetails kullanır, havale-instructions kaldırıldı", () => {
  for (const path of [
    "src/components/billing/billing-plan-manager.tsx",
    "src/components/billing/addon-purchase-dialog.tsx",
  ]) {
    const src = read(path)
    expect(src).toContain("<HavaleDetails havale={havale}")
    expect(src).not.toContain("HavaleInstructions")
    expect(src).not.toContain("havale-instructions")
  }
  expect(existsSync(join(root, "src/components/billing/havale-instructions.tsx"))).toBe(false)
})

test("yapılandırılmamış havale: destek uyarısı var, '—' satırı yok", () => {
  const html = render({ iban: "—", bank: "—", accountTitle: "—" })
  expect(html).toContain("destek ekibimizle iletişime geçin")
  expect(html).not.toContain(">—<")
  expect(html).not.toContain("—</span>")
})
