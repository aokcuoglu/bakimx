import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  brandModelSearchArgs,
  MODEL_FOLD_FROM,
  MODEL_FOLD_TO,
  modelHintText,
  modelSearchKey,
  sliceModels,
  WORKSHOP_MODEL_LIMIT,
} from "./model-search"
import { FOLD_FROM, normalizePartSearchTerm } from "@/lib/tr-search"

test("workshop limit stays 100 (#1342)", () => {
  expect(WORKSHOP_MODEL_LIMIT).toBe(100)
})

test("modelHintText only when truncated", () => {
  expect(modelHintText(true, 100, 100)).toContain("İlk 100")
  expect(modelHintText(false, 100, 100)).toBeNull()
})

describe("brandModelSearchArgs (#1343)", () => {
  test("no q -> brand-scoped, ordered, limit + 1, no scan cap", () => {
    expect(brandModelSearchArgs(2, undefined, 100)).toEqual({
      where: { brandId: 2 },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: 101,
    })
  })

  test("q is folded to the stored key and searched in the DB", () => {
    expect(brandModelSearchArgs(2, "Santa Fé", 100).where).toEqual({ brandId: 2, searchKey: { contains: "santafe" } })
    expect(brandModelSearchArgs(2, "ıbıza", 100).where).toEqual({ brandId: 2, searchKey: { contains: "ibiza" } })
    expect(modelSearchKey("  - . ")).toBe("")
  })

  test("a separator-only q does not filter", () => {
    expect(brandModelSearchArgs(2, "-", 5).where).toEqual({ brandId: 2 })
  })
})

test("sliceModels slices to limit and reports hasMore from the extra row", () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({ id: i, name: `M${i}` }))
  expect(sliceModels(rows, 3)).toEqual({ models: rows.slice(0, 3), hasMore: true })
  expect(sliceModels(rows, 4).hasMore).toBe(false)
})

/** SQL katlamasının JS ikizi: translate → lower → harf/rakam dışını sil. */
function sqlFold(value: string): string {
  let out = ""
  for (const ch of value) {
    const i = MODEL_FOLD_FROM.indexOf(ch)
    out += i === -1 ? ch : MODEL_FOLD_TO[i]
  }
  return out.toLowerCase().replace(/[^a-z0-9]/g, "")
}

describe("katlama tablosu", () => {
  test("aynı uzunlukta ve kaynak harfler tekrarsız (Postgres translate 1:1)", () => {
    expect([...MODEL_FOLD_FROM]).toHaveLength([...MODEL_FOLD_TO].length)
    expect(new Set(MODEL_FOLD_FROM).size).toBe([...MODEL_FOLD_FROM].length)
  })

  test("Türkçe/aksanlı alfabenin her harfi, küçük ve büyük, normalizePartSearchTerm ile aynı", () => {
    for (const ch of [...FOLD_FROM, ...MODEL_FOLD_FROM, "I", "i", "İ", "ı"]) {
      expect(sqlFold(`ab${ch}`)).toBe(normalizePartSearchTerm(`ab${ch}`))
    }
  })

  test("örnek model adlarında SQL ve JS anahtarı aynı", () => {
    for (const name of ["SANTA FÉ I (SM)", "SCÉNIC II (JM0/1_)", "IBIZA", "İBİZA", "ışık", "ÇAĞRI Ş-Ü", "C3 (FC_)"]) {
      expect(sqlFold(name)).toBe(normalizePartSearchTerm(name))
    }
  })
})

describe("vehicle_model_search_key migration'ı (#1343)", () => {
  const migrationsDir = join(import.meta.dir, "..", "..", "..", "prisma", "migrations")
  const dir = readdirSync(migrationsDir).find((name) => name.endsWith("_vehicle_model_search_key"))
  const sql = dir ? readFileSync(join(migrationsDir, dir, "migration.sql"), "utf8") : ""

  test("migration var", () => {
    expect(dir).toBeDefined()
  })

  test("katlama tablosu model-search.ts sabitleriyle aynı", () => {
    expect(sql).toContain(`'${MODEL_FOLD_FROM}', '${MODEL_FOLD_TO}'`)
  })

  test("tetikleyici her INSERT ve UPDATE'te koşar ve mevcut satırları doldurur", () => {
    const trigger = sql.match(/CREATE TRIGGER[^;]*;/)?.[0] ?? ""
    expect(trigger).toContain(`BEFORE INSERT OR UPDATE ON "vehicle_models"`)
    expect(trigger).not.toMatch(/UPDATE OF/i)
    expect(sql).toContain(`UPDATE "vehicle_models" SET "search_key" = ''`)
  })

  test("kolon NOT NULL DEFAULT '' (eski kod yazımı kırılmaz)", () => {
    expect(sql).toContain(`ADD COLUMN "search_key" TEXT NOT NULL DEFAULT ''`)
  })
})

test("hiçbir yazar searchKey'i elle yazmaz: katalog yazarları ham createMany kullanır, anahtar tetikleyicide", () => {
  const importer = readFileSync(join(import.meta.dir, "..", "..", "..", "scripts", "migrate-vehicle-catalog.ts"), "utf8")
  expect(importer).toContain("createMany")
  expect(importer).not.toContain("searchKey")
})
