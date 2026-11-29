import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const src = readFileSync(join(import.meta.dir, "lifecycle.ts"), "utf8")

function body(name: string): string {
  const start = src.indexOf(`export async function ${name}(`)
  expect(start).toBeGreaterThan(-1)
  const next = src.indexOf("\nexport ", start + 1)
  return src.slice(start, next === -1 ? undefined : next)
}

test("deneme ve abonelik uyarıları hesap başına süzülür (#1094)", () => {
  expect(body("sweepTrialWarnings")).toContain('await keepAccountWorkshops(workshops as TrialWorkshop[], "trialEndsAt")')
  expect(body("sweepSubscriptionWarnings")).toContain(
    'await keepAccountWorkshops(workshops as SubscriptionWorkshop[], "currentPeriodEnd")',
  )
  // Süzme tek sorguyla, hesap kuralıyla yapılır.
  expect(src).toContain("filterAccountWorkshops(workshops, orgWorkshops, dateField)")
})
