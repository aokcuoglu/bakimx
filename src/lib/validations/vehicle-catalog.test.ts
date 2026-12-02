import { describe, expect, test } from "bun:test"
import { parseAdminModelSearchQuery } from "./vehicle-catalog"

const parse = (qs: string) => parseAdminModelSearchQuery(new URLSearchParams(qs))

describe("parseAdminModelSearchQuery (#1308)", () => {
  test("brandId katı pozitif tam sayıdır", () => {
    for (const bad of ["", "brandId=0", "brandId=-1", "brandId=1e2", "brandId=abc", "brandId="]) {
      expect(parse(bad).success).toBe(false)
    }
    expect(parse("brandId=7").success).toBe(true)
  })

  test("q kırpılır, boşsa yoktur, 81 karakter reddedilir", () => {
    expect(parse("brandId=1&q=%20%20corsa%20").data?.q).toBe("corsa")
    expect(parse("brandId=1&q=%20%20").data?.q).toBeUndefined()
    expect(parse(`brandId=1&q=${"a".repeat(81)}`).success).toBe(false)
  })

  test("limit varsayılanı 200, 0 ve 201 reddedilir", () => {
    expect(parse("brandId=1").data?.limit).toBe(200)
    expect(parse("brandId=1&limit=0").success).toBe(false)
    expect(parse("brandId=1&limit=201").success).toBe(false)
    expect(parse("brandId=1&limit=50").data?.limit).toBe(50)
  })
})
