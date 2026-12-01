import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Prisma } from "@prisma/client"
import {
  findTaxNumberOwner,
  taxNumberBackfillSkippedWarning,
  taxNumberOwnerReusedWarning,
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

describe("ruhsat onayı route'u vergi no kontrolünü uygular (#1249)", () => {
  const route = readFileSync(
    join(ROOT, "src", "app", "api", "smart-capture", "confirm", "route.ts"),
    "utf8",
  )
  const txStart = route.indexOf("prisma.$transaction(")
  const tx = route.slice(txStart, route.indexOf("} catch (createError", txStart))

  test("sorgu transaction istemcisiyle ve oturumdaki workshopId ile yapılır", () => {
    expect(txStart).toBeGreaterThan(-1)
    expect(route).not.toContain("findTaxNumberOwner(prisma")
    expect(route).not.toMatch(/findTaxNumberOwner\([^)]*body/)
    const calls = tx.match(/findTaxNumberOwner\([^)]*\)/g) ?? []
    expect(calls).toHaveLength(2)
    for (const call of calls) expect(call).toStartWith("findTaxNumberOwner(tx, user.workshopId,")
  })

  test("yeni müşteri açılmadan önce vergi no sahibi aranır", () => {
    const guardAt = tx.indexOf("findTaxNumberOwner(tx, user.workshopId, taxIdentity.taxNumber)")
    const createAt = tx.indexOf("tx.customer.create(")
    expect(guardAt).toBeGreaterThan(-1)
    expect(createAt).toBeGreaterThan(guardAt)
    // Bulunan sahip atölyeye sabitli olarak yüklenir.
    expect(tx.slice(guardAt, createAt)).toContain("where: { id: taxOwner.id, workshopId: user.workshopId }")
  })

  test("boş vergi no doldurulurken müşterinin kendisi hariç tutulur ve kontrol yazımdan önce", () => {
    const backfillAt = tx.indexOf("findTaxNumberOwner(tx, user.workshopId, backfillTaxNumber, customer.id)")
    const updateAt = tx.indexOf("tx.customer.update(")
    expect(backfillAt).toBeGreaterThan(-1)
    expect(updateAt).toBeGreaterThan(backfillAt)
  })

  test("uyarılar transaction'dan döner, commit sonrası yanıta eklenir", () => {
    expect(tx).not.toMatch(/(?<![A-Za-z])warnings\.push\(/)
    expect(route.slice(route.indexOf("} catch (createError"))).toContain("warnings.push(...captureWarnings)")
  })
})
