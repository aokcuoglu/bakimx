import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { effectivePaidAddonKeys, currentPaidAddonKeys } from "./addon-pricing"
import { evaluateAddonCancelEligibility } from "./addon-cancellation"
import { isEffectivelyPaidAddonKey, paidAddonOrderKeys } from "./addon-paid"

describe("addon-paid yaprak yardımcıları", () => {
  test("anahtar satın alınmamışsa ücretli değil", () => {
    expect(isEffectivelyPaidAddonKey("ocrIntake", [], ["ocrIntake"])).toBe(false)
  })

  test("özellikleri açıksa ücretli, kapatılmışsa değil", () => {
    expect(isEffectivelyPaidAddonKey("ocrIntake", ["ocrIntake"], ["ocrIntake"])).toBe(true)
    expect(isEffectivelyPaidAddonKey("ocrIntake", ["ocrIntake"], [])).toBe(false)
  })

  test("vinLookup yalnız vinLookup ve partsCatalog birlikteyse kalır", () => {
    expect(isEffectivelyPaidAddonKey("vinLookup", ["vinLookup"], ["vinLookup"])).toBe(false)
    expect(isEffectivelyPaidAddonKey("vinLookup", ["vinLookup"], ["vinLookup", "partsCatalog"])).toBe(true)
  })

  test("bilinmeyen anahtar listeden düşer", () => {
    expect(paidAddonOrderKeys(["bogus", "ocrIntake"], ["ocrIntake"])).toEqual(["ocrIntake"])
  })

  test("fiyatlama ve iptal aynı süzgeci kullanır", () => {
    for (const addons of [[], ["ocrIntake"], ["vinLookup"], ["vinLookup", "partsCatalog"], ["ocrIntake", "vinLookup", "partsCatalog"]]) {
      const paidAddons = ["vinLookup", "ocrIntake"]
      const pricing = currentPaidAddonKeys({ paidAddons, addons })
      expect(effectivePaidAddonKeys({ paidAddons, addons, addonCancellations: [] })).toEqual(pricing)
      for (const key of ["vinLookup", "ocrIntake"] as const) {
        const cancel = evaluateAddonCancelEligibility({
          isAccountWorkshop: true,
          subscriptionStatus: "active",
          currentPeriodEnd: new Date("2099-01-01"),
          now: new Date("2098-01-01"),
          key,
          paidAddons,
          addons,
          hasPendingOrder: false,
          existing: [],
        })
        expect(cancel.ok).toBe(pricing.includes(key))
      }
    }
  })
})

describe("addon-pricing ↔ addon-cancellation döngüsü (#1204)", () => {
  const read = (f: string) => readFileSync(join(import.meta.dir, f), "utf8")
  const importsOf = (src: string) => [...src.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1])

  test("iki dosya birbirini içe aktarmaz (tip içe aktarımı dahil)", () => {
    expect(importsOf(read("addon-cancellation.ts")).filter((s) => s.endsWith("addon-pricing"))).toEqual([])
    expect(importsOf(read("addon-paid.ts")).filter((s) => s.endsWith("addon-cancellation"))).toEqual([])
  })

  test("yaprak modül pricing/cancellation'a ve prisma'ya bağlanmaz", () => {
    const specs = importsOf(read("addon-paid.ts"))
    expect(specs.filter((s) => /addon-(pricing|cancellation)|prisma/.test(s))).toEqual([])
  })
})
