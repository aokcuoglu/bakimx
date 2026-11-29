import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { ROLE_PERMISSIONS, actorCan } from "@/lib/roles"
import { assertCan, PermissionError } from "@/lib/rbac"
import type { AuthUser } from "@/lib/auth"
import { workScreenPermissions, workScreenTiles } from "@/lib/technician/work-screen"

/**
 * #1080 — `parts.purchase` yetkisi olmayan kullanıcı ofiste ve teknisyen
 * ekranında Dış Alım girişini görmez, sunucu da reddeder.
 *
 * Statik rol matrisinde (owner/manager/usta/staff/cirak) HER rol bu izni taşır;
 * izinsiz kullanıcı yalnızca ekip izin kümesi (`teamPermissions`) atanmış olandır.
 */

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8")

const noPurchase = { role: "usta", teamPermissions: ["order.edit", "records.create"] } as const

describe("parts.purchase — rol matrisi", () => {
  test("statik matriste her rol parts.purchase taşır (izinsiz kalan yalnız ekip izin kümesi)", () => {
    for (const role of ["owner", "manager", "usta", "staff", "cirak"] as const) {
      expect(actorCan({ role }, "parts.purchase")).toBe(true)
    }
    expect(Object.values(ROLE_PERMISSIONS).every((p) => p.includes("parts.purchase"))).toBe(true)
  })

  test("ekip izin kümesinde parts.purchase yoksa usta/çırak/yönetici dahi yapamaz; sahip her zaman yapar", () => {
    expect(actorCan(noPurchase, "parts.purchase")).toBe(false)
    expect(actorCan({ role: "cirak", teamPermissions: [] }, "parts.purchase")).toBe(false)
    expect(actorCan({ role: "manager", teamPermissions: ["order.edit"] }, "parts.purchase")).toBe(false)
    expect(actorCan({ role: "owner", teamPermissions: [] }, "parts.purchase")).toBe(true)
    expect(actorCan({ role: "usta", teamPermissions: ["parts.purchase"] }, "parts.purchase")).toBe(true)
  })
})

describe("sunucu kapısı", () => {
  test("assertCan, parts.purchase'sız kullanıcıyı PermissionError ile reddeder", () => {
    const user = { ...noPurchase, workshopId: "w1" } as unknown as AuthUser
    expect(() => assertCan(user, "parts.purchase")).toThrow(PermissionError)
    const allowed = { role: "usta", teamPermissions: ["parts.purchase"], workshopId: "w1" } as unknown as AuthUser
    expect(() => assertCan(allowed, "parts.purchase")).not.toThrow()
  })

  test("addPurchaseItemAction yetki + plan kapısından geçer; kapı assertCan'a bağlıdır", () => {
    const actions = read("src/app/(app)/orders/actions.ts")
    const body = actions.slice(actions.indexOf("export async function addPurchaseItemAction"))
    const gate = body.indexOf('requireWritableFeatureWorkshop("parts.purchase", "procurement")')
    expect(gate).toBeGreaterThan(-1)
    // Kapı, formdan okuma ve veri erişiminden ÖNCE gelir.
    expect(gate).toBeLessThan(body.indexOf("formData.get"))
    const auth = read("src/lib/auth.ts")
    const writable = auth.slice(auth.indexOf("export async function requireWritableWorkshop"))
    expect(writable.slice(0, writable.indexOf("}\n"))).toContain("assertCan(user, permission)")
  })
})

describe("teknisyen iş ekranı", () => {
  test("parts.purchase yoksa dış alım bağlamı kapalıdır (özellik açık olsa da)", () => {
    const perms = workScreenPermissions(noPurchase, true)
    expect(perms.canPurchase).toBe(false)
    expect(workScreenTiles(perms, false)).toContain("part")
  })

  test("yetkili rolde (özellik açık) dış alım bağlamı açılır; ayrı Dış Parça kutucuğu yok", () => {
    expect(workScreenPermissions({ role: "usta" }, true).canPurchase).toBe(true)
    expect(workScreenPermissions({ role: "owner" }, true).canPurchase).toBe(true)
    expect(workScreenTiles(workScreenPermissions({ role: "usta" }, true), false)).not.toContain("purchase" as never)
  })
})

describe("ofis iş emri sayfası", () => {
  test("tedarikçiler yalnız canPurchase iken yüklenir", () => {
    const page = read("src/app/(app)/orders/[id]/page.tsx")
    expect(page).toContain('const canPurchase = enabledFeatures.includes("procurement") && actorCan(user, "parts.purchase")')
    expect(page).toMatch(/canPurchase\s*\?\s*await prisma\.supplier\.findMany/)
  })
})
