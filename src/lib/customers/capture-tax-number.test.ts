import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Customer, Prisma } from "@prisma/client"
import {
  backfillCaptureTaxIdentity,
  findTaxNumberOwner,
  resolveCaptureCustomer,
  type CaptureCustomerDb,
  taxNumberBackfillSkippedWarning,
  taxNumberOwnerReusedWarning,
  withTaxNumberRaceRetry,
} from "@/lib/customers/capture-tax-number"
import type { RawQueryDb } from "@/lib/customers/duplicate-tax-number"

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

const ABC_OTO = {
  id: "c1",
  type: "corporate",
  firstName: null,
  lastName: null,
  fullName: "ABC OTO",
  companyName: "ABC OTO",
  phone: "5550000001",
}

describe("findTaxNumberOwner", () => {
  for (const value of [null, undefined, "", "12345", "0000000000", "1111111111"]) {
    test(`anlamsız numara (${JSON.stringify(value)}) veritabanına gitmez`, async () => {
      const { db, calls } = fakeDb([ABC_OTO])
      expect(await findTaxNumberOwner(db, "ws-1", value)).toBeNull()
      expect(calls).toHaveLength(0)
    })
  }

  test("atölye, rakamlara indirgenmiş numara ve hariç tutulan id bind parametresi", async () => {
    const { db, calls } = fakeDb([ABC_OTO])
    await findTaxNumberOwner(db, "ws-1", "123 456 7890", "c9")
    expect(calls).toHaveLength(1)
    expect(calls[0].values).toEqual(["ws-1", "1234567890", "c9"])
    expect(calls[0].text).toContain(`"workshopId" = $1`)
  })

  test("excludeId verilmezse hariç tutma yok", async () => {
    const { db, calls } = fakeDb([])
    await findTaxNumberOwner(db, "ws-1", "1234567890")
    expect(calls[0].values).toEqual(["ws-1", "1234567890"])
  })

  test("ilk (en eski) eşleşme döner", async () => {
    const { db } = fakeDb([
      ABC_OTO,
      { ...ABC_OTO, id: "c2", fullName: "DEMO FİLO", companyName: "DEMO FİLO" },
    ])
    expect(await findTaxNumberOwner(db, "ws-1", "1234567890")).toEqual({ id: "c1", label: "ABC OTO" })
  })

  test("eşleşme yoksa null", async () => {
    const { db } = fakeDb([])
    expect(await findTaxNumberOwner(db, "ws-1", "1234567890")).toBeNull()
  })
})

describe("uyarı metinleri", () => {
  test("mevcut müşteriye bağlandı", () => {
    expect(taxNumberOwnerReusedWarning({ id: "c1", label: "ABC OTO" })).toBe(
      "Ruhsattaki vergi numarası “ABC OTO” adlı müşteride kayıtlı; araç bu müşteriye bağlandı, yeni müşteri açılmadı.",
    )
  })

  test("doldurma atlandı", () => {
    expect(taxNumberBackfillSkippedWarning({ id: "c1", label: "ABC OTO" })).toBe(
      "Ruhsattaki vergi numarası “ABC OTO” adlı müşteride kayıtlı olduğu için bu müşteriye eklenmedi.",
    )
  })
})

type CustomerWhere = { workshopId: string; phone?: string; id?: string }

/**
 * Atölye müşteri tablosunun bellek içi sahtesi: `$queryRaw` vergi no
 * sorgusunun bind değerlerini (workshopId, rakamlar, excludeId) uygular,
 * `customer.*` çağrıları argümanlarıyla kaydedilir.
 */
function fakeCaptureDb(seed: Customer[]) {
  const rows = [...seed]
  const queries: Prisma.Sql[] = []
  const findFirst: CustomerWhere[] = []
  const created: Prisma.CustomerUncheckedCreateInput[] = []
  const updated: { where: { id: string }; data: Prisma.CustomerUncheckedUpdateInput }[] = []
  const db: CaptureCustomerDb = {
    async $queryRaw<T>(query: Prisma.Sql) {
      queries.push(query)
      const [workshopId, digits, excludeId] = query.values as string[]
      return rows
        .filter(
          (c) =>
            c.workshopId === workshopId &&
            (c.taxNumber || "").replace(/\D/g, "") === digits &&
            c.id !== excludeId,
        )
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()) as T
    },
    customer: {
      async findFirst({ where }) {
        findFirst.push(where)
        return (
          rows.find(
            (c) =>
              c.workshopId === where.workshopId &&
              (where.phone === undefined || c.phone === where.phone) &&
              (where.id === undefined || c.id === where.id),
          ) ?? null
        )
      },
      async create({ data }) {
        created.push(data)
        const row = customer({ ...(data as Partial<Customer>), id: `new-${created.length}` })
        rows.push(row)
        return row
      },
      async update(args) {
        updated.push(args)
        const row = rows.find((c) => c.id === args.where.id)
        if (!row) throw new Error("bulunamadı")
        Object.assign(row, args.data)
        return row
      },
    },
  }
  return { db, queries, findFirst, created, updated }
}

function customer(fields: Partial<Customer>): Customer {
  return {
    id: "c0",
    workshopId: "ws-1",
    type: "individual",
    firstName: null,
    lastName: null,
    fullName: null,
    companyName: null,
    phone: "5550000009",
    identityNumber: null,
    taxNumber: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...fields,
  } as Customer
}

const OLD_ABC = customer({
  id: "c-old",
  type: "corporate",
  companyName: "ABC OTO",
  phone: "5550000001",
  taxNumber: "1234567890",
  createdAt: new Date("2025-01-01T00:00:00Z"),
})
const NEW_ABC = customer({
  id: "c-new",
  type: "corporate",
  companyName: "ABC OTO ŞUBE",
  phone: "5550000002",
  taxNumber: "123 456 7890",
  createdAt: new Date("2026-01-01T00:00:00Z"),
})
const OTHER_WS = customer({
  id: "c-other",
  workshopId: "ws-2",
  type: "corporate",
  companyName: "BAŞKA ATÖLYE",
  phone: "5550000003",
  taxNumber: "1234567890",
  createdAt: new Date("2024-01-01T00:00:00Z"),
})

const baseInput = {
  workshopId: "ws-1",
  phone: "5550000099",
  ownerName: "ALİ",
  ownerSurname: "DEMO",
  taxIdentity: { identityNumber: null, taxNumber: "1234567890" },
  vehicleOwner: null,
}

describe("resolveCaptureCustomer", () => {
  test("vergi no sahibi varsa yeni müşteri açılmaz, sahip kullanılır ve uyarı döner", async () => {
    const { db, created, findFirst } = fakeCaptureDb([OLD_ABC, OTHER_WS])
    const result = await resolveCaptureCustomer(db, baseInput)
    expect(created).toHaveLength(0)
    expect(result.customer.id).toBe("c-old")
    expect(result.customerCreated).toBe(false)
    expect(result.matchedBy).toBe("taxNumber")
    expect(result.warnings).toEqual([
      "Ruhsattaki vergi numarası “ABC OTO” adlı müşteride kayıtlı; araç bu müşteriye bağlandı, yeni müşteri açılmadı.",
    ])
    // Sahip yüklenirken de atölyeye sabitli.
    expect(findFirst).toContainEqual({ id: "c-old", workshopId: "ws-1" })
  })

  test("başka atölyedeki aynı numara eşleşmez → yeni müşteri", async () => {
    const { db, created, queries } = fakeCaptureDb([OTHER_WS])
    const result = await resolveCaptureCustomer(db, baseInput)
    expect(queries[0].values).toEqual(["ws-1", "1234567890"])
    expect(result.customerCreated).toBe(true)
    expect(result.matchedBy).toBe("created")
    expect(result.warnings).toEqual([])
    expect(created).toEqual([
      {
        workshopId: "ws-1",
        type: "individual",
        firstName: "ALİ",
        lastName: "DEMO",
        fullName: "ALİ DEMO",
        phone: "5550000099",
        source: "walk_in",
        notes: "Ruhsat okuma ile oluşturuldu.",
        identityNumber: null,
        taxNumber: "1234567890",
      },
    ])
  })

  test("aracın mevcut sahibi numarayı taşıyorsa araç eski kopyaya taşınmaz", async () => {
    const { db, created, queries } = fakeCaptureDb([OLD_ABC, NEW_ABC])
    const result = await resolveCaptureCustomer(db, { ...baseInput, vehicleOwner: NEW_ABC })
    expect(result.customer.id).toBe("c-new")
    expect(result.matchedBy).toBe("taxNumber")
    expect(result.warnings).toEqual([
      "Ruhsattaki vergi numarası “ABC OTO ŞUBE” adlı müşteride kayıtlı; araç bu müşteriye bağlandı, yeni müşteri açılmadı.",
    ])
    expect(created).toHaveLength(0)
    expect(queries).toHaveLength(0)
  })

  test("aracın sahibi numarayı taşımıyorsa en eski sahip kullanılır", async () => {
    const owner = customer({ id: "c-veh", phone: "5550000004", taxNumber: null })
    const { db } = fakeCaptureDb([OLD_ABC, NEW_ABC, owner])
    const result = await resolveCaptureCustomer(db, { ...baseInput, vehicleOwner: owner })
    expect(result.customer.id).toBe("c-old")
  })

  test("telefon eşleşmesi vergi no sahibinden önce gelir", async () => {
    const byPhone = customer({ id: "c-phone", phone: "5550000099" })
    const { db, queries } = fakeCaptureDb([OLD_ABC, byPhone])
    const result = await resolveCaptureCustomer(db, baseInput)
    expect(result.customer.id).toBe("c-phone")
    expect(result.matchedBy).toBe("phone")
    expect(result.warnings).toEqual([])
    expect(queries).toHaveLength(0)
  })

  test("aracın sahibi telefonla eşleşiyorsa sorgu yapılmaz", async () => {
    const owner = customer({ id: "c-veh", phone: "0555 000 0099" })
    const { db, queries, findFirst } = fakeCaptureDb([OLD_ABC, owner])
    const result = await resolveCaptureCustomer(db, { ...baseInput, vehicleOwner: owner })
    expect(result.customer.id).toBe("c-veh")
    expect(result.matchedBy).toBe("vehicleOwner")
    expect(queries).toHaveLength(0)
    expect(findFirst).toHaveLength(0)
  })

  test("yer tutucu vergi no aranmaz", async () => {
    const placeholder = customer({ id: "c-ph", taxNumber: "0000000000" })
    const { db, queries } = fakeCaptureDb([placeholder])
    const result = await resolveCaptureCustomer(db, {
      ...baseInput,
      taxIdentity: { identityNumber: null, taxNumber: "0000000000" },
    })
    expect(queries).toHaveLength(0)
    expect(result.customerCreated).toBe(true)
  })
})

describe("backfillCaptureTaxIdentity", () => {
  test("numara başkasındaysa yalnız vergi no atlanır, kimlik no yazılır, uyarı döner", async () => {
    const byPhone = customer({ id: "c-phone", phone: "5550000099" })
    const { db, updated, queries } = fakeCaptureDb([OLD_ABC, byPhone])
    const result = await backfillCaptureTaxIdentity(db, "ws-1", byPhone, {
      identityNumber: "10000000146",
      taxNumber: "1234567890",
    })
    expect(queries[0].values).toEqual(["ws-1", "1234567890", "c-phone"])
    expect(updated).toEqual([{ where: { id: "c-phone" }, data: { identityNumber: "10000000146" } }])
    expect(result.customer.taxNumber).toBeNull()
    expect(result.warnings).toEqual([
      "Ruhsattaki vergi numarası “ABC OTO” adlı müşteride kayıtlı olduğu için bu müşteriye eklenmedi.",
    ])
  })

  test("çakışmada başka yazılacak alan yoksa güncelleme yapılmaz", async () => {
    const byPhone = customer({ id: "c-phone", phone: "5550000099" })
    const { db, updated } = fakeCaptureDb([OLD_ABC, byPhone])
    const result = await backfillCaptureTaxIdentity(db, "ws-1", byPhone, {
      identityNumber: null,
      taxNumber: "1234567890",
    })
    expect(updated).toHaveLength(0)
    expect(result.warnings).toHaveLength(1)
  })

  test("müşterinin kendisi eşleşmeden hariç tutulur → numara yazılır, uyarı yok", async () => {
    const self = customer({ id: "c-self", phone: "5550000099" })
    const { db, updated } = fakeCaptureDb([self, OTHER_WS])
    const result = await backfillCaptureTaxIdentity(db, "ws-1", self, {
      identityNumber: null,
      taxNumber: "1234567890",
    })
    expect(updated).toEqual([{ where: { id: "c-self" }, data: { taxNumber: "1234567890" } }])
    expect(result.customer.taxNumber).toBe("1234567890")
    expect(result.warnings).toEqual([])
  })

  test("dolu vergi no üzerine yazılmaz ve aranmaz", async () => {
    const filled = customer({ id: "c-f", taxNumber: "9876543210" })
    const { db, updated, queries } = fakeCaptureDb([filled, OLD_ABC])
    await backfillCaptureTaxIdentity(db, "ws-1", filled, { identityNumber: null, taxNumber: "1234567890" })
    expect(queries).toHaveLength(0)
    expect(updated).toHaveLength(0)
  })

  test("yer tutucu vergi no aranmaz", async () => {
    const empty = customer({ id: "c-e" })
    const { db, queries } = fakeCaptureDb([empty])
    await backfillCaptureTaxIdentity(db, "ws-1", empty, { identityNumber: null, taxNumber: "1111111111" })
    expect(queries).toHaveLength(0)
  })
})

const TAX_INDEX_VIOLATION = {
  code: "P2002",
  meta: {
    modelName: "Customer",
    driverAdapterError: {
      cause: {
        originalMessage: 'duplicate key value violates unique constraint "Customer_workshopId_taxNumberDigits_key"',
        constraint: { fields: ['"workshopId"', 'regexp_replace("taxNumber"'] },
      },
    },
  },
}

describe("withTaxNumberRaceRetry (#1251)", () => {
  test("vergi no dizin ihlalinde iş bir kez baştan koşar", async () => {
    let calls = 0
    const result = await withTaxNumberRaceRetry(async () => {
      calls += 1
      if (calls === 1) throw TAX_INDEX_VIOLATION
      return "ikinci deneme"
    })
    expect(result).toBe("ikinci deneme")
    expect(calls).toBe(2)
  })

  test("başka hata yeniden denenmez", async () => {
    let calls = 0
    const phoneViolation = { code: "P2002", meta: { target: ["workshopId", "phone"] } }
    await expect(
      withTaxNumberRaceRetry(async () => {
        calls += 1
        throw phoneViolation
      }),
    ).rejects.toBe(phoneViolation)
    expect(calls).toBe(1)
  })

  test("ikinci ihlal olduğu gibi fırlatılır (sonsuz döngü yok)", async () => {
    let calls = 0
    await expect(
      withTaxNumberRaceRetry(async () => {
        calls += 1
        throw TAX_INDEX_VIOLATION
      }),
    ).rejects.toBe(TAX_INDEX_VIOLATION)
    expect(calls).toBe(2)
  })
})

describe("ruhsat onayı route'u yardımcıları transaction içinde kullanır (#1249)", () => {
  const route = readFileSync(
    join(ROOT, "src", "app", "api", "smart-capture", "confirm", "route.ts"),
    "utf8",
  )
  const txStart = route.indexOf("prisma.$transaction(")
  const tx = route.slice(txStart, route.indexOf("} catch (createError", txStart))

  test("müşteri çözümlemesi ve doldurma tx + oturumdaki workshopId ile çağrılır", () => {
    expect(txStart).toBeGreaterThan(-1)
    expect(tx).toMatch(/resolveCaptureCustomer\(\s*tx\s*,\s*\{\s*workshopId:\s*user\.workshopId\s*,/)
    expect(tx).toMatch(/backfillCaptureTaxIdentity\(\s*tx\s*,\s*user\.workshopId\s*,/)
    expect(tx).toMatch(/vehicleOwner:\s*existingVehicle\?\.customer/)
    // Müşteri yazımı yalnız yardımcılardan geçer.
    expect(tx).not.toMatch(/tx\.customer\.(create|update)\s*\(/)
  })

  test("uyarılar transaction'dan döner, commit sonrası yanıta eklenir", () => {
    expect(tx).not.toMatch(/(?<![A-Za-z])warnings\.push\(/)
    expect(route.slice(route.indexOf("} catch (createError"))).toMatch(
      /warnings\.push\(\s*\.\.\.captureWarnings\s*\)/,
    )
  })

  test("transaction vergi no yarışına karşı yeniden denenir; ihlal plaka mesajından önce yakalanır (#1251)", () => {
    expect(route).toMatch(/withTaxNumberRaceRetry\(\(\) => prisma\.\$transaction\(/)
    const handler = route.slice(route.indexOf("} catch (createError"))
    const taxAt = handler.indexOf("isTaxNumberUniqueViolation(createError)")
    expect(taxAt).toBeGreaterThan(-1)
    expect(handler.indexOf('"Unique constraint"')).toBeGreaterThan(taxAt)
    expect(handler.slice(taxAt, handler.indexOf('"Unique constraint"'))).toContain("TAX_NUMBER_RACE_ERROR")
  })

  test("vergi no sahibi kullanıldığında denetim kaydına matchedBy yazılır", () => {
    expect(route).toMatch(/matchedBy === "taxNumber"\s*\?\s*\{\s*matchedBy:\s*"taxNumber"\s*\}/)
  })
})
