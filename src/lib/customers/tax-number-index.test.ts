import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { isMeaningfulNumber } from "@/lib/customers/duplicates"
import { CUSTOMER_TAX_NUMBER_UNIQUE_INDEX, isTaxNumberUniqueViolation } from "@/lib/customers/tax-number-index"

const ROOT = join(import.meta.dir, "..", "..", "..")
const MIGRATION_DIR = "20261201115644_customer_tax_number_unique"
const migration = readFileSync(join(ROOT, "prisma", "migrations", MIGRATION_DIR, "migration.sql"), "utf8")
const DIGITS_EXPR = `regexp_replace("taxNumber", '[^0-9]', '', 'g')`

/**
 * Gerçek istemcinin (adapter-pg) bu dizin için ürettiği P2002 şekli — izole
 * Postgres'te `123 456 7890` ile `1234567890` aynı atölyeye yazılarak birebir
 * yakalandı (#1251). `meta.target` yok; adaptör `Key (...)` ayrıntısını
 * virgülden böldüğü için ifade alan listesinde parçalara ayrılır.
 */
const ADAPTER_ERROR = {
  code: "P2002",
  meta: {
    modelName: "Customer",
    driverAdapterError: {
      name: "DriverAdapterError",
      cause: {
        originalCode: "23505",
        originalMessage: `duplicate key value violates unique constraint "${CUSTOMER_TAX_NUMBER_UNIQUE_INDEX}"`,
        kind: "UniqueConstraintViolation",
        constraint: {
          fields: ['"workshopId"', 'regexp_replace("taxNumber"', "'[^0-9]'::text", "''::text", "'g'::text"],
        },
      },
    },
  },
}

describe("isTaxNumberUniqueViolation", () => {
  test("adaptör şekli: hata metni dizin adını taşır", () => {
    expect(isTaxNumberUniqueViolation(ADAPTER_ERROR)).toBe(true)
  })

  test("adaptör şekli: yalnız alan listesi (ifade parçası) da yeter", () => {
    expect(
      isTaxNumberUniqueViolation({
        code: "P2002",
        meta: { driverAdapterError: { cause: { constraint: { fields: ['"workshopId"', 'regexp_replace("taxNumber"'] } } } },
      }),
    ).toBe(true)
  })

  test("klasik şekil: meta.target dizin adı", () => {
    expect(isTaxNumberUniqueViolation({ code: "P2002", meta: { target: CUSTOMER_TAX_NUMBER_UNIQUE_INDEX } })).toBe(true)
  })

  test("başka tekillik ihlalleri vergi no sayılmaz", () => {
    expect(
      isTaxNumberUniqueViolation({
        code: "P2002",
        meta: {
          driverAdapterError: {
            cause: {
              originalMessage: 'duplicate key value violates unique constraint "Customer_workshopId_phone_key"',
              constraint: { fields: ['"workshopId"', "phone"] },
            },
          },
        },
      }),
    ).toBe(false)
    expect(
      isTaxNumberUniqueViolation({
        code: "P2002",
        meta: { driverAdapterError: { cause: { constraint: { fields: ['"workshopId"', "username"] } } } },
      }),
    ).toBe(false)
    expect(isTaxNumberUniqueViolation({ code: "P2002", meta: { target: ["workshopId", "taxNumber"] } })).toBe(false)
  })

  test("P2002 olmayan hata ve boş değer", () => {
    expect(isTaxNumberUniqueViolation({ ...ADAPTER_ERROR, code: "P2025" })).toBe(false)
    expect(isTaxNumberUniqueViolation(new Error(CUSTOMER_TAX_NUMBER_UNIQUE_INDEX))).toBe(false)
    expect(isTaxNumberUniqueViolation(null)).toBe(false)
    expect(isTaxNumberUniqueViolation(undefined)).toBe(false)
  })
})

describe("migration ↔ uygulama eşliği (#1251)", () => {
  const createIndex = migration.slice(migration.indexOf("CREATE UNIQUE INDEX"))

  test("dizin adı, atölye kapsamı ve ifade uygulamadaki sorguyla aynı", () => {
    const lookup = readFileSync(join(ROOT, "src", "lib", "customers", "duplicate-tax-number.ts"), "utf8")
    expect(createIndex).toContain(`CREATE UNIQUE INDEX "${CUSTOMER_TAX_NUMBER_UNIQUE_INDEX}"`)
    expect(createIndex).toContain(`ON "Customer" ("workshopId", (${DIGITS_EXPR}))`)
    expect(lookup).toContain(`${DIGITS_EXPR} = \${digits}`)
  })

  test("dizin koşulu isMeaningfulNumber ile birebir", () => {
    const where = createIndex.slice(createIndex.indexOf("WHERE"))
    expect(where).toContain(`length(${DIGITS_EXPR}) >= 10`)
    const pattern = where.match(/!~ '([^']+)'/)?.[1]
    expect(pattern).toBeDefined()
    const placeholder = new RegExp(pattern!.replace("[0-9]", "\\d"))
    const indexed = (digits: string) => digits.length >= 10 && !placeholder.test(digits)
    for (const digits of [
      "",
      "123456789",
      "1234567890",
      "12345678901",
      "0000000000",
      "1111111111",
      "11111111112",
      "99999999999",
    ]) {
      expect({ digits, indexed: indexed(digits) }).toEqual({ digits, indexed: isMeaningfulNumber(digits) })
    }
  })

  test("ön kontrol dizinle aynı koşulu kullanır ve yalnız sayı raporlar", () => {
    const precheck = migration.slice(migration.indexOf("DO $$"), migration.indexOf("END $$;"))
    expect(precheck).toContain(`length(${DIGITS_EXPR}) >= 10`)
    expect(precheck).toContain(`${DIGITS_EXPR} !~ '^([0-9])\\1+$'`)
    expect(precheck).toContain(`GROUP BY "workshopId", ${DIGITS_EXPR}`)
    // Public loglara atölye kimliği ya da vergi numarası basılmaz.
    expect(precheck).toMatch(/RAISE EXCEPTION '[^']*%[^']*', dup_groups;/)
  })

  test("şema dizini belgeler (migrate dev düşürmeyi önerirse kabul edilmez)", () => {
    const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf8")
    const note = schema.slice(0, schema.indexOf("model Customer {"))
    expect(note).toContain(`HAM dizin: \`${CUSTOMER_TAX_NUMBER_UNIQUE_INDEX}\``)
  })
})
