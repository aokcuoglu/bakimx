import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// #1312: Next 16, server action içindeki HERHANGİ bir revalidatePath'te (yol eşleşmese de)
// çağıran rotayı yeniden çizer. createBillingOrder /checkout'tan çağrılır; yeniden çizilen
// sayfa yeni bekleyen siparişi görüp /settings/billing?pendingBlocked=1'e yönlendirir ya da
// sihirbazı kilitli bekleyen sipariş kartıyla değiştirir — DonePanel / CardPaymentPanel kaybolur.

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

function functionBody(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`)
  expect(start).toBeGreaterThan(-1)
  const end = src.indexOf("\nexport ", start + 1)
  return src.slice(start, end === -1 ? undefined : end)
}

const ACTIONS = "src/app/(app)/billing/actions.ts"

test("createBillingOrder çağıran rotayı yeniden çizdirmez (#1312)", () => {
  const body = stripComments(functionBody(read(ACTIONS), "createBillingOrder"))
  expect(body).toContain("tx.billingOrder.create(")
  expect(body).not.toContain("revalidatePath(")
  expect(body).not.toContain("revalidateTag(")
  expect(body).not.toMatch(/\brefresh\(/)
})

test("/checkout yeniden açılınca bekleyen sipariş davranışı korunur (#1312)", () => {
  const src = read("src/app/checkout/page.tsx")
  expect(src).toContain('redirect("/settings/billing?pendingBlocked=1")')
  expect(src).toContain("if (pendingOrder && planLocked)")
})

test("sihirbaz sipariş sonrası paneli kendi durumundan çizer, sayfayı tazelemez (#1312)", () => {
  const src = read("src/components/billing/purchase-wizard.tsx")
  expect(src).not.toContain("router.refresh(")
  expect(src).toContain("<CardPaymentPanel")
  expect(src).toContain("<DonePanel")
})

test("kart siparişi iptali /settings/billing'i yenilemeye devam eder (#1312)", () => {
  const body = functionBody(read(ACTIONS), "cancelPendingBillingOrder")
  expect(body).toContain('revalidatePath("/settings/billing")')
})

test("kilitli planda DonePanel (app) grubuna bağlantı vermez, /checkout'ta kalır (#1325)", () => {
  const page = read("src/app/checkout/page.tsx")
  expect(page).toContain("planLocked={planLocked}")
  const src = stripComments(read("src/components/billing/purchase-wizard.tsx"))
  const done = src.slice(src.indexOf("function DonePanel("), src.indexOf("function Field("))
  const locked = done.indexOf("planLocked ? (")
  const unlocked = done.indexOf('href="/settings/billing"')
  expect(locked).toBeGreaterThan(-1)
  // /settings/billing bağlantısı yalnız kilitsiz dalda (ternary'nin ikinci kolu).
  expect(unlocked).toBeGreaterThan(done.indexOf(") : (", locked))
  expect(done.slice(locked, unlocked)).toContain("window.location.reload()")
  expect(done.slice(locked, done.indexOf(") : (", locked))).not.toContain("/settings/billing")
})

test("CardPaymentPanel (app) grubuna bağlantı içermez (#1325)", () => {
  const src = read("src/components/billing/card-payment-panel.tsx")
  expect(src).not.toContain("/settings/")
  expect(src).not.toContain("next/link")
})

test("kilitli planda marka logosu ve kart formu (app) bağlantısı vermez (#1325)", () => {
  const rail = stripComments(read("src/components/billing/brand-rail.tsx"))
  expect(rail).toMatch(/planLocked\s*\?\s*\(/)
  const lockedBranch = rail.slice(rail.search(/planLocked\s*\?\s*\(/), rail.search(/\)\s*:\s*\(/))
  expect(lockedBranch).not.toMatch(/href=|<Link/)
  // /dashboard bağlantısı yalnız kilitsiz kolda.
  expect(rail.search(/href="\/dashboard"/)).toBeGreaterThan(rail.search(/\)\s*:\s*\(/))
  expect(stripComments(read("src/components/billing/purchase-wizard.tsx"))).toMatch(/<BrandRail[^>]*planLocked=\{planLocked\}/)
  const card = stripComments(read("src/components/billing/card-form-fields.tsx"))
  expect(card).not.toMatch(/href=\s*["'{`]\/?(dashboard|settings)/)
  expect(card).not.toMatch(/router\.(push|replace)\(\s*["'`]\/(dashboard|settings)/)
})

test("havale sonrası panel 'Siparişiniz alındı' der, 'Hesabınız hazır' demez (#1307)", () => {
  const src = stripComments(read("src/components/billing/purchase-wizard.tsx"))
  const done = src.slice(src.indexOf("function DonePanel("), src.indexOf("function Field("))
  expect(done).toContain("Siparişiniz alındı")
  expect(done).toContain("referans koduyla yapın")
  expect(done).not.toContain("Hesabınız hazır")
})
