import { describe, expect, test } from "bun:test"
import type { Prisma } from "@prisma/client"
import {
  buildCustomerListWhere,
  CUSTOMER_LIST_ORDER_BY,
  parseCustomerListFilters,
  type CustomerListFilters,
} from "@/lib/customers/list-query"

const NONE: CustomerListFilters = { q: "", type: "", tag: "", source: "" }

function parts(where: Prisma.CustomerWhereInput): Prisma.CustomerWhereInput[] {
  return where.AND as Prisma.CustomerWhereInput[]
}

describe("parseCustomerListFilters", () => {
  test("geçerli değerler aynen geçer, q kırpılır", () => {
    expect(parseCustomerListFilters({ q: "  ABC OTO ", type: "corporate", tag: "fleet", source: "walk_in" })).toEqual({
      q: "ABC OTO",
      type: "corporate",
      tag: "fleet",
      source: "walk_in",
    })
  })

  test("enum dışı tip/etiket/kaynak düşer", () => {
    expect(parseCustomerListFilters({ type: "admin", tag: "gold", source: "tv" })).toEqual(NONE)
  })

  test("eksik ve tekrarlanan parametreler", () => {
    expect(parseCustomerListFilters({})).toEqual(NONE)
    expect(parseCustomerListFilters({ q: ["isik", "abc"], type: ["individual", "corporate"] })).toMatchObject({
      q: "isik",
      type: "individual",
    })
  })
})

describe("buildCustomerListWhere", () => {
  test("atölye her zaman üst düzeyde, filtre yoksa ek koşul yok", () => {
    const where = buildCustomerListWhere("ws-1", NONE)
    expect(where.workshopId).toBe("ws-1")
    expect(parts(where)).toEqual([])
  })

  test("3+ karakterli aramada katlanmış ad koşulu OR listesinde", () => {
    const where = buildCustomerListWhere("ws-1", { ...NONE, q: "ABC OTO" })
    const or = parts(where)[0].OR ?? []
    expect(or).toContainEqual({ nameKey: { contains: "abcoto" } })
    expect(or).toContainEqual({ companyName: { contains: "ABC OTO", mode: "insensitive" } })
    expect(or).toContainEqual({ phone: { contains: "ABC OTO" } })
    expect(or).toContainEqual({ vehicles: { some: { plate: { contains: "ABC OTO", mode: "insensitive" } } } })
  })

  test("2 karakterli aramada katlanmış ad koşulu yok", () => {
    const or = parts(buildCustomerListWhere("ws-1", { ...NONE, q: "ab" }))[0].OR ?? []
    expect(or.some((clause) => "nameKey" in clause)).toBe(false)
    expect(or.length).toBeGreaterThan(0)
  })

  test("arama ve filtreler AND'le birleşir, atölye ezilmez", () => {
    const where = buildCustomerListWhere("ws-1", { q: "isik", type: "corporate", tag: "vip", source: "google" })
    expect(where.workshopId).toBe("ws-1")
    const and = parts(where)
    expect(and).toHaveLength(4)
    expect(and[0].OR).toContainEqual({ nameKey: { contains: "isik" } })
    expect(and.slice(1)).toEqual([{ type: "corporate" }, { tag: "vip" }, { source: "google" }])
  })

  test("sıra kararlı: createdAt sonra id", () => {
    expect(CUSTOMER_LIST_ORDER_BY).toEqual([{ createdAt: "desc" }, { id: "desc" }])
  })
})
