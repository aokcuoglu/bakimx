import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Prisma } from "@prisma/client"
import {
  duplicateTaxNumberBlock,
  findCustomersByTaxNumber,
  normalizeTaxNumber,
  shouldCheckTaxNumber,
  type RawQueryDb,
} from "@/lib/customers/duplicate-tax-number"
import { ALLOW_DUPLICATE_PHONE_FIELD } from "@/lib/customers/duplicate-phone"

const ROOT = join(import.meta.dir, "..", "..", "..")

function fakeDb(rows: unknown[]) {
  const calls: Prisma.Sql[] = []
  const db: RawQueryDb = {
    async $queryRaw<T>(query: Prisma.Sql) {
      calls.push(query)
      return rows as T
    },
  }
  return { db, calls }
}

describe("normalizeTaxNumber", () => {
  test("yalnız rakamlar kalır", () => {
    expect(normalizeTaxNumber("123 456 7890")).toBe("1234567890")
    expect(normalizeTaxNumber("123-456-78.90")).toBe("1234567890")
    expect(normalizeTaxNumber(null)).toBe("")
    expect(normalizeTaxNumber(undefined)).toBe("")
  })
})

describe("shouldCheckTaxNumber", () => {
  test("kurumsal oluşturma → rakamlar", () => {
    expect(shouldCheckTaxNumber({ type: "corporate", taxNumber: "123 456 7890" })).toBe("1234567890")
  })

  test("bireysel kayıt kontrol edilmez", () => {
    expect(shouldCheckTaxNumber({ type: "individual", taxNumber: "1234567890" })).toBeNull()
  })

  test("boş, kısa ya da yer tutucu numara kontrol edilmez", () => {
    expect(shouldCheckTaxNumber({ type: "corporate", taxNumber: "" })).toBeNull()
    expect(shouldCheckTaxNumber({ type: "corporate", taxNumber: "12345" })).toBeNull()
    expect(shouldCheckTaxNumber({ type: "corporate", taxNumber: "0000000000" })).toBeNull()
    expect(shouldCheckTaxNumber({ type: "corporate", taxNumber: "1111111111" })).toBeNull()
  })

  test("güncellemede numara ve tip değişmediyse kontrol atlanır (eski kopya düzenlenebilir)", () => {
    expect(
      shouldCheckTaxNumber({
        type: "corporate",
        taxNumber: "1234567890",
        previous: { type: "corporate", taxNumber: "123 456 7890" },
      }),
    ).toBeNull()
  })

  test("güncellemede numara değiştiyse kontrol edilir", () => {
    expect(
      shouldCheckTaxNumber({
        type: "corporate",
        taxNumber: "9876543210",
        previous: { type: "corporate", taxNumber: "1234567890" },
      }),
    ).toBe("9876543210")
    expect(
      shouldCheckTaxNumber({
        type: "corporate",
        taxNumber: "1234567890",
        previous: { type: "corporate", taxNumber: null },
      }),
    ).toBe("1234567890")
  })

  test("bireyselden kurumsala geçişte aynı numara da kontrol edilir", () => {
    expect(
      shouldCheckTaxNumber({
        type: "corporate",
        taxNumber: "1234567890",
        previous: { type: "individual", taxNumber: "1234567890" },
      }),
    ).toBe("1234567890")
  })
})

describe("findCustomersByTaxNumber", () => {
  test("atölyeye sabitli, rakamlar ve hariç tutulan id bind parametresi", async () => {
    const { db, calls } = fakeDb([
      { id: "c1", type: "corporate", firstName: null, lastName: null, fullName: "ABC OTO", companyName: "ABC OTO", phone: "5550000001" },
      { id: "c2", type: "individual", firstName: "ALİ", lastName: "DEMO", fullName: null, companyName: null, phone: "5550000002" },
    ])
    const result = await findCustomersByTaxNumber(db, "ws-1", "1234567890", "c9")
    expect(result).toEqual([
      { id: "c1", label: "ABC OTO" },
      { id: "c2", label: "ALİ DEMO" },
    ])
    expect(calls).toHaveLength(1)
    const sql = calls[0]
    expect(sql.values).toEqual(["ws-1", "1234567890", "c9"])
    expect(sql.text).toContain(`"workshopId" = $1`)
    expect(sql.text).toContain(`regexp_replace("taxNumber", '[^0-9]', '', 'g') = $2`)
    expect(sql.text).toContain("id <> $3")
  })

  test("excludeId yoksa hariç tutma koşulu da yok", async () => {
    const { db, calls } = fakeDb([])
    expect(await findCustomersByTaxNumber(db, "ws-1", "1234567890")).toEqual([])
    expect(calls[0].values).toEqual(["ws-1", "1234567890"])
    expect(calls[0].text).not.toContain("id <>")
  })

  test("boş numara veritabanına gitmez", async () => {
    const { db, calls } = fakeDb([])
    expect(await findCustomersByTaxNumber(db, "ws-1", "")).toEqual([])
    expect(calls).toHaveLength(0)
  })
})

describe("duplicateTaxNumberBlock", () => {
  test("tek eşleşme: kesin engel, tür taxNumber", () => {
    const block = duplicateTaxNumberBlock([{ id: "c1", label: "ABC OTO" }])
    expect(block).toEqual({
      error: "Bu vergi numarası zaten “ABC OTO” adlı müşteride kayıtlı. Aynı vergi numarasıyla ikinci müşteri açılamaz.",
      duplicateKind: "taxNumber",
      existingCustomers: [{ id: "c1", label: "ABC OTO" }],
      existingCustomer: { id: "c1", label: "ABC OTO" },
    })
  })

  test("birden çok eşleşme listelenir", () => {
    const block = duplicateTaxNumberBlock([
      { id: "c1", label: "ABC OTO" },
      { id: "c2", label: "DEMO FİLO A.Ş." },
    ])
    expect(block.error).toBe(
      "Bu vergi numarası zaten şu müşterilerde kayıtlı: “ABC OTO”, “DEMO FİLO A.Ş.”. Aynı vergi numarasıyla ikinci müşteri açılamaz.",
    )
  })
})

describe("müşteri action'ları vergi no engelini uygular", () => {
  const actions = readFileSync(join(ROOT, "src", "app", "(app)", "customers", "actions.ts"), "utf8")
  const body = (name: string) => {
    const start = actions.indexOf(`export async function ${name}(`)
    const end = actions.indexOf("\nexport async function ", start + 1)
    return actions.slice(start, end === -1 ? undefined : end)
  }

  for (const name of ["createCustomerAction", "updateCustomerAction", "updateCustomerContactAction"]) {
    test(`${name}: vergi no kontrolü telefon onayından önce ve ona bağlı değil`, () => {
      const fn = body(name)
      expect(fn).toContain("shouldCheckTaxNumber(")
      expect(fn).toContain("findCustomersByTaxNumber(prisma, user.workshopId")
      expect(fn).toContain("duplicateTaxNumberBlock(")
      const taxAt = fn.indexOf("findCustomersByTaxNumber(")
      const phoneAt = fn.indexOf("isDuplicatePhoneConfirmed(")
      expect(taxAt).toBeGreaterThan(-1)
      expect(phoneAt).toBeGreaterThan(taxAt)
      // Engel bir onay alanıyla atlanamaz.
      const taxBlock = fn.slice(fn.indexOf("shouldCheckTaxNumber("), phoneAt)
      expect(taxBlock).not.toContain("isDuplicatePhoneConfirmed")
      expect(taxBlock).not.toContain(ALLOW_DUPLICATE_PHONE_FIELD)
    })
  }

  test("güncellemeler düzenlenen kaydı eşleşmeden hariç tutar", () => {
    expect(body("updateCustomerAction")).toContain("findCustomersByTaxNumber(prisma, user.workshopId, taxDigits, customerId)")
    expect(body("updateCustomerContactAction")).toContain("findCustomersByTaxNumber(prisma, user.workshopId, taxDigits, customerId)")
  })
})

describe("vergi no eşleşmesinin arayüz yolu", () => {
  const read = (...parts: string[]) => readFileSync(join(ROOT, "src", ...parts), "utf8")

  test("müşteri arama/oluşturma: alan hatası ve kapalı Vergi bölümü açılır", () => {
    const search = read("components", "customers", "customer-search-or-create.tsx")
    expect(search).toMatch(/kind === "taxNumber"\) setShowExtra\(true\)/)
    expect(search).toMatch(/duplicateKind === "taxNumber"\s*\?\s*\{ taxNumber:/)
  })

  test("kayıtlı plakada vergi no engeli ilerleme yolunu tarif eder (atlatma yok)", () => {
    const wizard = read("components", "intake", "vehicle-entry-wizard.tsx")
    expect(wizard).toMatch(/ownerDupeKind === "taxNumber" \? REGISTERED_OWNER_TAX_HINT/)
    expect(wizard).toContain("Olası Mükerrerler")
  })
})
