import { describe, expect, test } from "bun:test"
import {
  addonsFromToggles,
  branchSlotsSchema,
  diffAddons,
  extraVinQuotaSchema,
  ocrExtraScansFormSchema,
  ocrExtraScansSchema,
  togglesFromAddons,
  workshopAddonsSchema,
} from "@/lib/validations/workshop-addons"

test("workshopAddonsSchema yalnız bilinen ek özellik anahtarlarını kabul eder", () => {
  expect(workshopAddonsSchema.safeParse(["vinLookup", "eInvoice"]).success).toBe(true)
  expect(workshopAddonsSchema.safeParse([]).success).toBe(true)
  expect(workshopAddonsSchema.safeParse(["appointments"]).success).toBe(false)
  expect(workshopAddonsSchema.safeParse(["uydurma"]).success).toBe(false)
  expect(workshopAddonsSchema.safeParse("vinLookup").success).toBe(false)
})

test("extraVinQuotaSchema tam sayı, 0..100.000 aralığı ve sayı dizgesini kabul eder", () => {
  expect(extraVinQuotaSchema.parse("2500")).toBe(2500)
  expect(extraVinQuotaSchema.parse(0)).toBe(0)
  expect(extraVinQuotaSchema.safeParse(-1).success).toBe(false)
  expect(extraVinQuotaSchema.safeParse(1.5).success).toBe(false)
  expect(extraVinQuotaSchema.safeParse(100_001).success).toBe(false)
  expect(extraVinQuotaSchema.safeParse("abc").success).toBe(false)
  // boş girdi sessizce 0'a çevrilmez
  for (const empty of [null, undefined, "", "  ", []]) {
    expect(extraVinQuotaSchema.safeParse(empty).success).toBe(false)
  }
  const blank = extraVinQuotaSchema.safeParse("")
  expect(blank.success ? "" : blank.error.issues[0]?.message).toBe("Ek kota boş bırakılamaz.")
})

test("diffAddons önce/sonra, eklenen ve kaldırılanı normalize ederek verir", () => {
  expect(diffAddons(["vinLookup", "eski-deger"], ["multiBranch", "vinLookup", "vinLookup"])).toEqual({
    before: ["vinLookup"],
    after: ["vinLookup", "multiBranch"],
    added: ["multiBranch"],
    removed: [],
  })
  const none = diffAddons(["ocrIntake"], ["ocrIntake"])
  expect(none.added).toEqual([])
  expect(none.removed).toEqual([])
})

test("form anahtar haritası ile liste birbirine döner", () => {
  const toggles = togglesFromAddons(["ocrIntake", "bilinmeyen"])
  expect(toggles.ocrIntake).toBe(true)
  expect(toggles.vinLookup).toBe(false)
  expect(addonsFromToggles(toggles)).toEqual(["ocrIntake"])
})

describe("branchSlotsSchema (#1050)", () => {
  test("0–20 tam sayı kabul, dışı red", () => {
    for (const ok of [0, 1, 20]) expect(branchSlotsSchema.safeParse(ok).success).toBe(true)
    for (const bad of [-1, 21, 1.5, "2", null]) expect(branchSlotsSchema.safeParse(bad).success).toBe(false)
  })
})

describe("ocrExtraScansSchema (#1113)", () => {
  test("0..10.000 tam sayı ve sayı dizgesini kabul eder", () => {
    expect(ocrExtraScansSchema.parse(0)).toBe(0)
    expect(ocrExtraScansSchema.parse("500")).toBe(500)
    expect(ocrExtraScansSchema.parse(10_000)).toBe(10_000)
  })

  test("negatif, kesirli, üst sınır aşımı ve boş girdi reddedilir", () => {
    const message = (value: unknown) => {
      const r = ocrExtraScansSchema.safeParse(value)
      return r.success ? null : r.error.issues[0]?.message
    }
    expect(message(-1)).toBe("Ek tarama hakkı negatif olamaz.")
    expect(message(10_001)).toBe("Ek tarama hakkı en fazla 10.000 olabilir.")
    expect(message("abc")).toBe("Ek tarama hakkı sayı olmalıdır.")
    expect(ocrExtraScansSchema.safeParse(1.5).success).toBe(false)
    for (const empty of [null, undefined, "", "  ", []]) {
      expect(ocrExtraScansSchema.safeParse(empty).success).toBe(false)
    }
  })

  test("form şeması sayıyı ve sınırları doğrular", () => {
    expect(ocrExtraScansFormSchema.parse({ ocrExtraScans: 250 })).toEqual({ ocrExtraScans: 250 })
    expect(ocrExtraScansFormSchema.parse({ ocrExtraScans: 10_000 })).toEqual({ ocrExtraScans: 10_000 })
    expect(ocrExtraScansFormSchema.safeParse({ ocrExtraScans: 10_001 }).success).toBe(false)
    expect(ocrExtraScansFormSchema.safeParse({ ocrExtraScans: -1 }).success).toBe(false)
  })

  test("form şeması: boşaltılmış kutu sessizce 0 olmaz, 'Bir sayı girin.' der", () => {
    const message = (value: unknown) => {
      const r = ocrExtraScansFormSchema.safeParse({ ocrExtraScans: value })
      return r.success ? null : r.error.issues[0]?.message
    }
    expect(message(undefined)).toBe("Bir sayı girin.")
    expect(message(Number.NaN)).toBe("Bir sayı girin.")
    expect(message("")).toBe("Bir sayı girin.")
    expect(ocrExtraScansFormSchema.safeParse({}).success).toBe(false)
  })
})
