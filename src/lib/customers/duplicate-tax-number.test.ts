import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Prisma } from "@prisma/client"
import {
  duplicateTaxNumberBlock,
  findCustomersByTaxNumber,
  normalizeTaxNumber,
  shouldCheckTaxNumber,
  TAX_NUMBER_RACE_ERROR,
  taxNumberViolationBlock,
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
  test("oluşturma → rakamlar", () => {
    expect(shouldCheckTaxNumber({ taxNumber: "123 456 7890" })).toBe("1234567890")
  })

  test("boş, kısa ya da yer tutucu numara kontrol edilmez", () => {
    expect(shouldCheckTaxNumber({ taxNumber: "" })).toBeNull()
    expect(shouldCheckTaxNumber({ taxNumber: null })).toBeNull()
    expect(shouldCheckTaxNumber({ taxNumber: "12345" })).toBeNull()
    expect(shouldCheckTaxNumber({ taxNumber: "0000000000" })).toBeNull()
    expect(shouldCheckTaxNumber({ taxNumber: "1111111111" })).toBeNull()
  })

  test("güncellemede numara değişmediyse kontrol atlanır", () => {
    expect(shouldCheckTaxNumber({ taxNumber: "1234567890", previousTaxNumber: "123 456 7890" })).toBeNull()
  })

  test("güncellemede numara değiştiyse ya da önceden boşsa kontrol edilir", () => {
    expect(shouldCheckTaxNumber({ taxNumber: "9876543210", previousTaxNumber: "1234567890" })).toBe("9876543210")
    expect(shouldCheckTaxNumber({ taxNumber: "1234567890", previousTaxNumber: null })).toBe("1234567890")
  })

  test("kural müşteri tipinden bağımsız: girişte tip yok (#1251)", () => {
    const source = readFileSync(join(ROOT, "src", "lib", "customers", "duplicate-tax-number.ts"), "utf8")
    const fn = source.slice(source.indexOf("export function shouldCheckTaxNumber("))
    expect(fn.slice(0, fn.indexOf("\n}\n"))).not.toContain("corporate")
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

  for (const name of ["createCustomerAction", "updateCustomerAction"]) {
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

    test(`${name}: yazımdaki dizin ihlali #1238 mesajına çevrilir, telefon dalından önce (#1251)`, () => {
      const fn = body(name)
      const catchBlock = fn.slice(fn.indexOf("} catch (err) {"))
      const taxAt = catchBlock.indexOf("isTaxNumberUniqueViolation(err)")
      expect(taxAt).toBeGreaterThan(-1)
      expect(catchBlock.indexOf('isUniqueConstraintError(err, "phone")')).toBeGreaterThan(taxAt)
      expect(catchBlock).toContain("taxNumberViolationBlock(prisma, user.workshopId, data.taxNumber")
    })
  }

  test("güncelleme düzenlenen kaydı eşleşmeden hariç tutar", () => {
    const fn = body("updateCustomerAction")
    expect(fn).toContain("findCustomersByTaxNumber(prisma, user.workshopId, taxDigits, customerId)")
    expect(fn).toContain("taxNumberViolationBlock(prisma, user.workshopId, data.taxNumber, customerId)")
  })

  test("sahip kartı vergi numarası yazmaz: tip değişikliği için ayrıca kontrol yok", () => {
    const fn = body("updateCustomerContactAction")
    expect(fn).not.toContain("taxNumber")
    expect(fn).not.toContain("shouldCheckTaxNumber(")
  })
})

describe("taxNumberViolationBlock (#1251)", () => {
  test("sahip yeniden okunur → #1238 engeli; düzenlenen kayıt hariç", async () => {
    const { db, calls } = fakeDb([
      { id: "c1", type: "corporate", firstName: null, lastName: null, fullName: "ABC OTO", companyName: "ABC OTO", phone: "5550000001" },
    ])
    expect(await taxNumberViolationBlock(db, "ws-1", "123 456 7890", "c9")).toEqual(
      duplicateTaxNumberBlock([{ id: "c1", label: "ABC OTO" }]),
    )
    expect(calls[0].values).toEqual(["ws-1", "1234567890", "c9"])
  })

  test("sahip bulunamazsa genel yarış mesajı, ham hata yok", async () => {
    const { db } = fakeDb([])
    expect(await taxNumberViolationBlock(db, "ws-1", "1234567890")).toEqual({ error: TAX_NUMBER_RACE_ERROR })
  })
})

describe("vergi no eşleşmesinin arayüz yolu", () => {
  const read = (...parts: string[]) => readFileSync(join(ROOT, "src", ...parts), "utf8")

  test("müşteri arama/oluşturma: alan hatası ve kapalı Vergi bölümü açılır", () => {
    const search = read("components", "customers", "customer-search-or-create.tsx")
    expect(search).toMatch(/kind === "taxNumber"\) setShowExtra\(true\)/)
    expect(search).toMatch(/duplicateKind === "taxNumber"\s*\?\s*\{ taxNumber:/)
  })
})
