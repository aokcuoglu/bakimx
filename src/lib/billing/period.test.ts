import { expect, test } from "bun:test"
import { addPeriod, periodStartFrom } from "@/lib/billing/period"

test("addPeriod adds one calendar month", () => {
  expect(addPeriod(new Date("2026-01-15T00:00:00Z"), "monthly").toISOString()).toBe(
    new Date("2026-02-15T00:00:00Z").toISOString()
  )
})

test("addPeriod adds one calendar year", () => {
  expect(addPeriod(new Date("2026-01-15T00:00:00Z"), "yearly").getUTCFullYear()).toBe(2027)
})

// #1044: TR wall-clock helper — "2026-01-31T10:00" in Istanbul → UTC instant.
const tr = (local: string) => new Date(`${local}:00+03:00`)
const iso = (d: Date) => d.toISOString()

test("addPeriod clamps 31 Jan to the last day of February (non-leap)", () => {
  expect(iso(addPeriod(tr("2026-01-31T10:00"), "monthly"))).toBe(iso(tr("2026-02-28T10:00")))
})

test("addPeriod clamps 31 Jan to 29 Feb in a leap year", () => {
  expect(iso(addPeriod(tr("2028-01-31T10:00"), "monthly"))).toBe(iso(tr("2028-02-29T10:00")))
})

test("addPeriod clamps 31 Mar to 30 Apr", () => {
  expect(iso(addPeriod(tr("2026-03-31T10:00"), "monthly"))).toBe(iso(tr("2026-04-30T10:00")))
})

test("addPeriod clamps 30 Jan to 28 Feb", () => {
  expect(iso(addPeriod(tr("2026-01-30T10:00"), "monthly"))).toBe(iso(tr("2026-02-28T10:00")))
})

test("addPeriod keeps a mid-month day unchanged", () => {
  expect(iso(addPeriod(tr("2026-07-15T10:00"), "monthly"))).toBe(iso(tr("2026-08-15T10:00")))
})

test("addPeriod rolls 31 Dec over to 31 Jan of the next year", () => {
  expect(iso(addPeriod(tr("2026-12-31T10:00"), "monthly"))).toBe(iso(tr("2027-01-31T10:00")))
})

test("addPeriod yearly clamps 29 Feb to 28 Feb on a non-leap year", () => {
  expect(iso(addPeriod(tr("2028-02-29T10:00"), "yearly"))).toBe(iso(tr("2029-02-28T10:00")))
})

test("addPeriod yearly keeps an ordinary date", () => {
  expect(iso(addPeriod(tr("2026-03-31T10:00"), "yearly"))).toBe(iso(tr("2027-03-31T10:00")))
})

test("addPeriod counts on the Istanbul calendar, not UTC (TR just past midnight)", () => {
  // 2026-05-31T21:30Z = TR 1 Jun 00:30 → TR 1 Jul 00:30, not clamped as "31 May".
  const start = new Date("2026-05-31T21:30:00Z")
  expect(iso(addPeriod(start, "monthly"))).toBe("2026-06-30T21:30:00.000Z")
})

test("addPeriod preserves the time of day", () => {
  expect(iso(addPeriod(tr("2026-01-31T23:59"), "monthly"))).toBe(iso(tr("2026-02-28T23:59")))
  const withMs = new Date("2026-04-10T07:08:09.123Z")
  expect(iso(addPeriod(withMs, "monthly"))).toBe("2026-05-10T07:08:09.123Z")
})

test("addPeriod does not mutate its input", () => {
  const start = tr("2026-01-31T10:00")
  const before = start.getTime()
  addPeriod(start, "monthly")
  addPeriod(start, "yearly")
  expect(start.getTime()).toBe(before)
})

test("periodStartFrom extends from a future period end (early renewal)", () => {
  const now = new Date("2026-01-10T00:00:00Z")
  const end = new Date("2026-02-01T00:00:00Z")
  expect(periodStartFrom(end, now).toISOString()).toBe(end.toISOString())
})

test("periodStartFrom uses now when no/expired period", () => {
  const now = new Date("2026-03-10T00:00:00Z")
  expect(periodStartFrom(null, now).toISOString()).toBe(now.toISOString())
  expect(periodStartFrom(new Date("2026-01-01T00:00:00Z"), now).toISOString()).toBe(now.toISOString())
})
