import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { normalizeCustomerNameKey } from "@/lib/customers/name-key"
import { customerNameKeyWhere, NAME_FOLD_FROM, NAME_FOLD_TO } from "@/lib/customers/name-search"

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

describe("customerNameKeyWhere", () => {
  test("3 karakterden kısa ya da harf/rakam içermeyen sorgu koşul üretmez", () => {
    expect(customerNameKeyWhere("ab")).toBeNull()
    expect(customerNameKeyWhere("  . - ")).toBeNull()
  })

  test("boşluk / nokta / büyük-küçük harf farkı aynı anahtara iner", () => {
    for (const query of ["ABC OTO", "abcoto", "Abc Oto."]) {
      expect(customerNameKeyWhere(query)).toEqual({ nameKey: { contains: "abcoto" } })
    }
  })

  test("Türkçe harfler katlanır: IŞIK / ışık → isik", () => {
    for (const query of ["IŞIK", "ışık", "isik"]) {
      expect(customerNameKeyWhere(query)).toEqual({ nameKey: { contains: "isik" } })
    }
  })
})

/**
 * Kolonu tetikleyici doldurur (#1250); katlama migration SQL'inde yaşar. Bu
 * tarama tablonun TS sabitleriyle birebir aynı kaldığını, dört ad alanının da
 * katlandığını ve tetikleyicinin her INSERT/UPDATE'te koştuğunu bekçiler.
 */
describe("customer_name_key migration'ı", () => {
  const migrationsDir = join(import.meta.dir, "..", "..", "..", "prisma", "migrations")
  const dir = readdirSync(migrationsDir).find((name) => name.endsWith("_customer_name_key"))
  const sql = dir ? readFileSync(join(migrationsDir, dir, "migration.sql"), "utf8") : ""

  test("migration var", () => {
    expect(dir).toBeDefined()
  })

  test("katlama tablosu name-search.ts sabitleriyle aynı", () => {
    expect(sql).toContain(`'${NAME_FOLD_FROM}', '${NAME_FOLD_TO}'`)
  })

  test("tetikleyici her INSERT ve UPDATE'te, kolon kısıtı olmadan koşar", () => {
    const trigger = sql.match(/CREATE TRIGGER[^;]*;/)?.[0] ?? ""
    expect(trigger).toContain(`BEFORE INSERT OR UPDATE ON "Customer"`)
    expect(trigger).toContain("FOR EACH ROW")
    expect(trigger).not.toMatch(/UPDATE OF/i)
  })

  test("dört ad alanı katlanır", () => {
    for (const field of [
      `"customer_name_fold"(NEW."fullName")`,
      `"customer_name_fold"(NEW."companyName")`,
      `"customer_name_fold"(coalesce(NEW."firstName", '') || coalesce(NEW."lastName", ''))`,
      `"customer_name_fold"(NEW."contactName")`,
    ]) {
      expect(sql).toContain(field)
    }
  })

  test("eklenti kurmaz (pg_trgm bilinçli olarak yok)", () => {
    expect(sql).not.toMatch(/CREATE EXTENSION/i)
  })
})
