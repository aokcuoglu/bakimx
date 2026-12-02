import { afterEach, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { getHavaleInstructions, isHavaleConfigured } from "./provider"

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

test("ortak HavaleDetails IBAN, banka, alıcı, açıklama talimatı ve kopyalamayı çizer", () => {
  const src = read("src/components/billing/havale-details.tsx")
  for (const needle of ["havale.iban", "havale.bank", "havale.accountTitle", "referansını yazın", "navigator.clipboard", "toast.success", "destek ekibimizle"]) {
    expect(src).toContain(needle)
  }
  expect(src).toContain("isHavaleConfigured(havale)")
})

test("DonePanel ve kilitli havale kartı aynı bileşeni kullanır; kart varyantı değişmez", () => {
  expect(read("src/components/billing/purchase-wizard.tsx")).toContain("<HavaleDetails")
  const page = read("src/app/checkout/page.tsx")
  expect(page).toContain("<HavaleDetails havale={HAVALE}")
  expect(page).toContain("Ödemeye devam et")
  expect(page).toContain("Başlattığınız kart ödemesi henüz tamamlanmadı")
})
