import type { BillingCycle } from "@prisma/client"
import { ISTANBUL_UTC_OFFSET_MS } from "@/lib/istanbul-time"

function daysInUtcMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

/**
 * Period end = start + 1 calendar month (monthly) or + 1 calendar year (yearly),
 * counted on the Europe/Istanbul calendar (#1044).
 *
 * - **Month-end clamp:** when the target month is shorter, the day is clamped to
 *   its last day instead of overflowing into the next month (31 Jan → 28/29 Feb,
 *   31 Mar → 30 Apr; yearly 29 Feb → 28 Feb on a non-leap year). Plain
 *   `setUTCMonth(+1)` turned 31 Jan into 3 Mar.
 * - **Istanbul wall time:** Turkey is fixed UTC+03:00 with no DST, so the start is
 *   shifted by `ISTANBUL_UTC_OFFSET_MS`, its UTC fields are read as Istanbul
 *   wall-clock fields, and the result is shifted back. A start at TR 1 Jun 00:30
 *   (31 May 21:30Z) therefore ends at TR 1 Jul 00:30, not clamped as "31 May".
 * - The time-of-day is preserved and the input is not mutated.
 */
export function addPeriod(start: Date, cycle: BillingCycle): Date {
  const local = new Date(start.getTime() + ISTANBUL_UTC_OFFSET_MS)
  const year = local.getUTCFullYear()
  const month = local.getUTCMonth()
  const day = local.getUTCDate()

  const targetYear = cycle === "yearly" ? year + 1 : month === 11 ? year + 1 : year
  const targetMonth = cycle === "yearly" ? month : (month + 1) % 12
  const targetDay = Math.min(day, daysInUtcMonth(targetYear, targetMonth))

  const localEndAsUtc = Date.UTC(
    targetYear,
    targetMonth,
    targetDay,
    local.getUTCHours(),
    local.getUTCMinutes(),
    local.getUTCSeconds(),
    local.getUTCMilliseconds(),
  )
  return new Date(localEndAsUtc - ISTANBUL_UTC_OFFSET_MS)
}

/**
 * New period start: extend from the current period end if it's still in the
 * future (early renewal must not shorten the paid window); otherwise start now.
 */
export function periodStartFrom(currentPeriodEnd: Date | null, now: Date): Date {
  return currentPeriodEnd && currentPeriodEnd.getTime() > now.getTime() ? currentPeriodEnd : now
}
