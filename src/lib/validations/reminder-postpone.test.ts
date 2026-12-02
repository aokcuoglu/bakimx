import { describe, expect, test } from "bun:test"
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
  test("çapraz alan hatası yalnız dueDate yoluna bağlanır", () => {
    const r = reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "" })
    expect(r.success ? [] : r.error.issues.map((i) => i.path.join("."))).toEqual(["dueDate"])
  })
  test("geçersiz KM reddedilir", () => {
    expect(reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "0" }).success).toBe(false)
    expect(reminderPostponeSchema.safeParse({ dueDate: "", dueMileage: "-5" }).success).toBe(false)
  })
})
