import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  ALLOW_DUPLICATE_PHONE_FIELD,
  isDuplicatePhoneConfirmed,
  resolveDuplicatePhone,
} from "@/lib/customers/duplicate-phone"

const ROOT = join(import.meta.dir, "..", "..", "..")

function formDataWith(value: string | null) {
  const fd = new FormData()
  if (value !== null) fd.set(ALLOW_DUPLICATE_PHONE_FIELD, value)
  return fd
}

test("confirmation is opt-in: missing or unknown values do not proceed", () => {
  expect(isDuplicatePhoneConfirmed(formDataWith(null))).toBe(false)
  expect(isDuplicatePhoneConfirmed(formDataWith("yes"))).toBe(false)
  expect(isDuplicatePhoneConfirmed(formDataWith(""))).toBe(false)
})

test("confirmation accepts the form/API truthy values", () => {
  expect(isDuplicatePhoneConfirmed(formDataWith("on"))).toBe(true)
  expect(isDuplicatePhoneConfirmed(formDataWith("true"))).toBe(true)
  expect(isDuplicatePhoneConfirmed(formDataWith("1"))).toBe(true)
})

test("no existing owners → proceed without confirmation", () => {
  expect(resolveDuplicatePhone([], false)).toEqual({ ok: true })
})

test("existing owner without confirmation → warning, not a hard block payload", () => {
  const result = resolveDuplicatePhone([{ id: "c1", label: "AHMET YILMAZ" }], false)
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error("expected warning")
  expect(result.error).toBe("Bu telefon numarası zaten AHMET YILMAZ adlı müşteriye ait.")
  expect(result.duplicateKind).toBe("phone")
  expect(result.existingCustomers).toEqual([{ id: "c1", label: "AHMET YILMAZ" }])
  expect(result.existingCustomer).toEqual({ id: "c1", label: "AHMET YILMAZ" })
})

test("multiple owners are listed so the advisor can pick the right record", () => {
  const result = resolveDuplicatePhone(
    [
      { id: "c1", label: "AHMET YILMAZ" },
      { id: "c2", label: "ABC Lojistik" },
    ],
    false,
  )
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error("expected warning")
  expect(result.error).toBe("Bu telefon numarası zaten şu müşterilere ait: AHMET YILMAZ, ABC Lojistik.")
})

test("confirmed duplicate proceeds", () => {
  expect(resolveDuplicatePhone([{ id: "c1", label: "AHMET YILMAZ" }], true)).toEqual({ ok: true })
})

test("Customer phone is indexed but not unique — duplicates are a warned choice", () => {
  const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf8")
  const customer = schema.match(/model Customer \{[\s\S]*?\n\}/)?.[0] ?? ""
  expect(customer).not.toContain("@@unique([workshopId, phone])")
  expect(customer).toContain("@@index([workshopId, phone])")
})

test("create surfaces keep the warn-then-confirm contract", () => {
  const actions = readFileSync(join(ROOT, "src", "app", "(app)", "customers", "actions.ts"), "utf8")
  const search = readFileSync(join(ROOT, "src", "components", "customers", "customer-search-or-create.tsx"), "utf8")
  const form = readFileSync(join(ROOT, "src", "components", "customers", "customer-create-form.tsx"), "utf8")
  const wizard = readFileSync(join(ROOT, "src", "components", "intake", "vehicle-entry-wizard.tsx"), "utf8")
  expect(actions).toContain("resolveDuplicatePhone")
  expect(actions).toContain("isDuplicatePhoneConfirmed")
  expect(actions).toContain("duplicateKind: duplicate.duplicateKind")
  expect(search).toContain("ALLOW_DUPLICATE_PHONE_FIELD")
  expect(form).toContain("ALLOW_DUPLICATE_PHONE_FIELD")
  expect(wizard).toContain("ALLOW_DUPLICATE_PHONE_FIELD")
  // #1238: three surfaces share one notice; using the existing customer is the
  // primary action, a same-phone new record is only offered for phone matches.
  for (const source of [search, form, wizard]) {
    expect(source).toContain("<DuplicateCustomerNotice")
  }
  // Prop adları ve bağlandıkları şey aranır; JSX biçimi serbest.
  expect(search).toMatch(/onUseExisting=\{[^}]*onSelected\(/)
  expect(search).toMatch(/onCreateAnyway=\{\s*duplicateKind === "phone"/)
  expect(form).toMatch(/onCreateAnyway=\{\s*duplicateKind === "phone"/)
  expect(form).toContain("Yine de kaydet")
  expect(wizard).toMatch(/onUseExisting=\{[^}]*pickExistingOwner\(/)
  // Düzenleme bağlamında ("Yine de kaydet") açıklama da düzenlemeye uyar.
  expect(form).toMatch(/hint=\{[^}]*EDIT_PHONE_HINT/)
  expect(wizard).toMatch(/hint=\{[^}]*EDIT_PHONE_HINT/)
})

test("shared notice: existing customer is primary, create-anyway is ghost and phone-only", () => {
  const notice = readFileSync(join(ROOT, "src", "components", "customers", "duplicate-customer-notice.tsx"), "utf8")
  expect(notice).toContain('useExistingLabel = "Bu müşteriyi kullan"')
  expect(notice).toContain('createAnywayLabel = "Yine de yeni müşteri oluştur"')
  expect(notice).toContain("const showCreateAnyway = !tax && !!onCreateAnyway")
  expect(notice).toMatch(/variant="ghost"[\s\S]*onClick=\{onCreateAnyway\}/)
  expect(notice).toContain("Aynı vergi numarasıyla ikinci müşteri açılamaz.")
  // Çağıran açıklamayı ezebilir; çerçeveli kap içinde satırlar bir kademe küçük köşe alır.
  expect(notice).toMatch(/hint \?\?/)
  expect(notice).toMatch(/bare \? "rounded-sm" : "rounded-md"/)
})
