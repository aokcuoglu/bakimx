import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { reminderPostponeSchema } from "./reminder"

describe("reminderPostponeSchema", () => {
  test("tarih ve KM ikisi de boşsa reddeder", () => {
    const r = reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "" })
    expect(r.success).toBe(false)
  })
  test("yalnız tarih ya da yalnız KM kabul edilir", () => {
    expect(reminderPostponeSchema.safeParse({ dueDate: "2026-12-10", dueMileage: "" }).success).toBe(true)
    expect(reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "20000" }).success).toBe(true)
  })
  test("geçersiz KM reddedilir", () => {
    expect(reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "0" }).success).toBe(false)
    expect(reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "-5" }).success).toBe(false)
  })
})

describe("detay sayfaları Link>Button sarmalaması (#1364)", () => {
  for (const f of [
    "src/components/parts/part-detail.tsx",
    "src/components/suppliers/supplier-detail.tsx",
    "src/components/reminders/reminder-detail.tsx",
  ]) {
    test(f, () => {
      const src = readFileSync(f, "utf8")
      expect(/<Link\b[^>]*>\s*<Button\b/.test(src)).toBe(false)
    })
  }
})
