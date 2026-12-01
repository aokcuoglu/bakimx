import { describe, expect, test } from "bun:test"
import type { Prisma } from "@prisma/client"
import type { RawQueryDb } from "@/lib/customers/duplicate-tax-number"
import { normalizeCustomerNameKey } from "@/lib/customers/name-key"
import { findCustomerIdsByNameKey, NAME_FOLD_FROM, NAME_FOLD_TO } from "@/lib/customers/name-search"

function fakeDb(rows: { id: string }[] = []) {
  const calls: Prisma.Sql[] = []
  const db: RawQueryDb = {
    async $queryRaw<T>(query: Prisma.Sql) {
      calls.push(query)
      return rows as T
    },
  }
  return { db, calls }
}

/** SQL katlamasının JS ikizi: translate → lower → harf/rakam dışını sil. */
function sqlFold(value: string): string {
  let out = ""
  for (const ch of value) {
    const i = NAME_FOLD_FROM.indexOf(ch)
    out += i === -1 ? ch : NAME_FOLD_TO[i]
  }
  return out.toLowerCase().replace(/[^a-z0-9]/g, "")
}

describe("katlama tablosu", () => {
  test("iki dize aynı uzunlukta ve kaynak harfler tekrarsız (Postgres translate 1:1)", () => {
    expect([...NAME_FOLD_FROM]).toHaveLength([...NAME_FOLD_TO].length)
    expect(new Set(NAME_FOLD_FROM).size).toBe([...NAME_FOLD_FROM].length)
  })

  test("her karakter normalizeCustomerNameKey ile aynı sonuca iner", () => {
    for (const ch of NAME_FOLD_FROM) {
      expect(sqlFold(`ab${ch}`)).toBe(normalizeCustomerNameKey(`ab${ch}`))
    }
  })

  test("örnek adlarda SQL ve JS anahtarı aynı", () => {
    for (const name of ["ABC OTO", "Abc Oto.", "IŞIK", "ışık", "İSTANBUL FİLO", "DEMO FİLO A.Ş.", "Çağlar Öztürk"]) {
      expect(sqlFold(name)).toBe(normalizeCustomerNameKey(name))
    }
  })
})

describe("findCustomerIdsByNameKey", () => {
  test("3 karakterden kısa ya da harf/rakam içermeyen sorgu veritabanına gitmez", async () => {
    const { db, calls } = fakeDb()
    expect(await findCustomerIdsByNameKey(db, "ws-1", "ab", 8)).toEqual([])
    expect(await findCustomerIdsByNameKey(db, "ws-1", "  . - ", 8)).toEqual([])
    expect(calls).toHaveLength(0)
  })

  test("boşluk / nokta / büyük-küçük harf farkı aynı desene iner", async () => {
    for (const query of ["ABC OTO", "abcoto", "Abc Oto."]) {
      const { db, calls } = fakeDb()
      await findCustomerIdsByNameKey(db, "ws-1", query, 8)
      expect(calls[0].values).toContain("%abcoto%")
    }
  })

  test("Türkçe harfler katlanır: IŞIK / ışık → isik", async () => {
    for (const query of ["IŞIK", "ışık", "isik"]) {
      const { db, calls } = fakeDb()
      await findCustomerIdsByNameKey(db, "ws-1", query, 8)
      expect(calls[0].values).toContain("%isik%")
    }
  })

  test("atölyeye sabitli, limit bind parametresi, id'ler döner", async () => {
    const { db, calls } = fakeDb([{ id: "c1" }, { id: "c2" }])
    expect(await findCustomerIdsByNameKey(db, "ws-1", "abc oto", 500)).toEqual(["c1", "c2"])
    const sql = calls[0]
    expect(sql.values[0]).toBe("ws-1")
    expect(sql.text).toContain(`"workshopId" = $1`)
    expect(sql.values.at(-1)).toBe(500)
    expect(sql.text).toMatch(/LIMIT \$\d+/)
    // Her ad kolonu katlanır; tablo bind parametresi olarak gider.
    for (const col of [`"fullName"`, `"companyName"`, `"contactName"`, `coalesce("firstName", '') || coalesce("lastName", '')`]) {
      expect(sql.text).toContain(col)
    }
    expect(sql.values).toContain(NAME_FOLD_FROM)
    expect(sql.values).toContain(NAME_FOLD_TO)
  })
})
