import { describe, expect, test } from "bun:test"
import { NAV_GROUPS, filterNavGroupsByPermission } from "./app-nav"

const hrefs = (groups: ReturnType<typeof filterNavGroupsByPermission>) =>
  groups.flatMap((g) => g.items.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]))

describe("menü izin süzmesi (#1488)", () => {
  test("sahip Kasa'yı ve çocuklarını görür", () => {
    expect(hrefs(filterNavGroupsByPermission(NAV_GROUPS, { role: "owner" }))).toEqual(
      expect.arrayContaining(["/cashbox", "/cashbox/payments", "/cashbox/aging"]),
    )
  })
  test("ekipsiz müdür Kasa'yı görür", () => {
    expect(hrefs(filterNavGroupsByPermission(NAV_GROUPS, { role: "manager" }))).toContain("/cashbox")
  })
  test("kasa izni olmayan ekip izinli müdür Kasa'yı çocuklarıyla görmez", () => {
    const out = hrefs(filterNavGroupsByPermission(NAV_GROUPS, { role: "manager", teamPermissions: ["records.create"] }))
    expect(out.filter((h) => h.startsWith("/cashbox"))).toEqual([])
    expect(out).toContain("/orders")
  })
  test("ekip izni cashbox.manage verirse görünür", () => {
    expect(hrefs(filterNavGroupsByPermission(NAV_GROUPS, { role: "manager", teamPermissions: ["cashbox.manage"] }))).toContain("/cashbox")
  })
  test("kimlik yoksa izinli öğe gizlenir, izinsiz öğeler kalır", () => {
    const out = hrefs(filterNavGroupsByPermission(NAV_GROUPS, null))
    expect(out).not.toContain("/cashbox")
    expect(out).toContain("/dashboard")
  })
})
