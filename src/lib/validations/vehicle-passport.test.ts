import { describe, expect, test } from "bun:test"
import {
  passportLinkDefaults,
  passportLinkPayload,
  passportLinkSchema,
  passportTokenCreateSchema,
  passportTokenUpdateSchema,
  isPastIstanbulDay,
} from "@/lib/validations/vehicle-passport"
import { istanbulDayKey, istanbulDayStart } from "@/lib/istanbul-time"

const todayKey = () => istanbulDayKey(new Date())
const dayKey = (offset: number) => istanbulDayKey(istanbulDayStart(new Date(), offset))

function firstMessage(schema: typeof passportTokenCreateSchema | typeof passportTokenUpdateSchema, input: unknown) {
  const r = schema.safeParse(input)
  expect(r.success).toBe(false)
  return r.success ? "" : (r.error.issues[0]?.message ?? "")
}

describe("passportTokenCreateSchema (#1388)", () => {
  test("boş gövde varsayılanları verir", () => {
    const r = passportTokenCreateSchema.parse({})
    expect(r.label).toBeNull()
    expect(r.expiresAt).toBeNull()
    expect(r.showPaymentStatus).toBe(false)
    expect(r.showPhotos).toBe(true)
  })
  test("gün İstanbul gün sonuna çevrilir", () => {
    expect(passportTokenCreateSchema.parse({ expiresAt: "2099-01-31" }).expiresAt?.toISOString()).toBe(
      "2099-01-31T20:59:59.999Z",
    )
  })
  test("null etiket ve null expiresAt kabul edilir (süresiz, etiketsiz)", () => {
    const r = passportTokenCreateSchema.parse({ label: null, expiresAt: null })
    expect(r.label).toBeNull()
    expect(r.expiresAt).toBeNull()
  })
  test("etiket kırpılır", () => {
    expect(passportTokenCreateSchema.parse({ label: "  Sigorta " }).label).toBe("Sigorta")
  })
  test("istemci gövdesi geçer", () => {
    expect(passportTokenCreateSchema.safeParse(passportLinkPayload(passportLinkDefaults)).success).toBe(true)
  })
  test.each([
    ["takvimde olmayan gün", { expiresAt: "2026-02-31" }],
    ["tarih değil", { expiresAt: "yarın" }],
    ["uzun etiket", { label: "a".repeat(101) }],
    ["boolean olmayan seçenek", { showPhotos: "evet" }],
    ["null gövde", null],
  ])("%s Türkçe hata verir", (_n, input) => {
    const msg = firstMessage(passportTokenCreateSchema, input)
    expect(msg).not.toBe("")
    expect(msg).not.toContain("Invalid")
  })
})

describe("passportTokenUpdateSchema (#1388)", () => {
  test("yalnız verilen alan döner", () => {
    const r = passportTokenUpdateSchema.parse({ isActive: false })
    expect(r).toEqual({ isActive: false })
    expect(r.expiresAt).toBeUndefined()
  })
  test("label null etiketi temizler", () => {
    expect(passportTokenUpdateSchema.parse({ label: null }).label).toBeNull()
  })
  test("expiresAt null süreyi kaldırır, gün gün sonuna çevrilir", () => {
    expect(passportTokenUpdateSchema.parse({ expiresAt: null }).expiresAt).toBeNull()
    expect(passportTokenUpdateSchema.parse({ expiresAt: "2099-01-31" }).expiresAt?.toISOString()).toBe(
      "2099-01-31T20:59:59.999Z",
    )
  })
  test.each([
    ["takvimde olmayan gün", { expiresAt: "2026-02-31" }],
    ["isActive string", { isActive: "evet" }],
    ["uzun etiket", { label: "a".repeat(101) }],
    ["dizi gövde", []],
  ])("%s Türkçe hata verir", (_n, input) => {
    const msg = firstMessage(passportTokenUpdateSchema, input)
    expect(msg).not.toContain("Invalid")
    expect(msg).not.toBe("")
  })
})

describe("passportLinkSchema", () => {
  test("varsayılanlar geçerli", () => {
    expect(passportLinkSchema.safeParse(passportLinkDefaults).success).toBe(true)
  })

  test("geçersiz tarih ve uzun etiket reddedilir", () => {
    expect(passportLinkSchema.safeParse({ ...passportLinkDefaults, expiresAt: "yarın" }).success).toBe(false)
    expect(passportLinkSchema.safeParse({ ...passportLinkDefaults, label: "x".repeat(101) }).success).toBe(false)
  })

  test("geçerli tarih kabul edilir", () => {
    expect(passportLinkSchema.safeParse({ ...passportLinkDefaults, expiresAt: "2099-01-31" }).success).toBe(true)
  })
})

describe("passportLinkPayload", () => {
  test("boş etiket/tarih undefined olur, görünürlük aynen geçer", () => {
    expect(passportLinkPayload(passportLinkDefaults)).toEqual({
      label: undefined,
      expiresAt: undefined,
      showServiceHistory: true,
      showWorkOrders: true,
      showDamages: true,
      showPhotos: true,
      showReminders: true,
      showPaymentStatus: false,
    })
  })

  test("dolu değerler korunur", () => {
    const p = passportLinkPayload({ ...passportLinkDefaults, label: "Müşteri", expiresAt: "2099-01-31" })
    expect(p.label).toBe("Müşteri")
    expect(p.expiresAt).toBe("2099-01-31")
  })
})

describe("geçmiş son kullanma tarihi (#1403)", () => {
  const schemas = [
    ["create", passportTokenCreateSchema],
    ["update", passportTokenUpdateSchema],
  ] as const
  test.each(schemas)("%s: dün reddedilir", (_n, schema) => {
    expect(firstMessage(schema, { expiresAt: dayKey(-1) })).toBe("Son kullanma tarihi bugünden önce olamaz")
  })
  test.each(schemas)("%s: bugün geçerli, gün sonuna çevrilir", (_n, schema) => {
    const r = schema.safeParse({ expiresAt: todayKey() })
    expect(r.success).toBe(true)
    const end = r.success ? r.data.expiresAt : null
    expect(end?.getTime()).toBe(istanbulDayStart(new Date(), 1).getTime() - 1)
  })
  test.each(schemas)("%s: null süresiz kalır", (_n, schema) => {
    const r = schema.parse({ expiresAt: null })
    expect(r.expiresAt).toBeNull()
  })
  test("istemci şeması dünü reddeder, bugünü ve boşu kabul eder", () => {
    const parse = (expiresAt: string) => passportLinkSchema.safeParse({ ...passportLinkDefaults, expiresAt }).success
    expect(parse(dayKey(-1))).toBe(false)
    expect(parse(todayKey())).toBe(true)
    expect(parse("")).toBe(true)
  })
  test("isPastIstanbulDay İstanbul gün sınırını kullanır", () => {
    const now = new Date("2026-12-03T21:30:00Z") // İstanbul'da 04.12 00:30
    expect(isPastIstanbulDay("2026-12-03", now)).toBe(true)
    expect(isPastIstanbulDay("2026-12-04", now)).toBe(false)
  })
})
