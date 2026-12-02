import { describe, expect, test } from "bun:test"
import { MAX_VEHICLE_TYPE_IDS, parsePositiveId, parseVehicleTypeIds } from "./vehicle-type-lookup"

describe("parseVehicleTypeIds", () => {
  test("boş girdi boş liste döner", () => {
    expect(parseVehicleTypeIds(null)).toEqual([])
    expect(parseVehicleTypeIds("")).toEqual([])
    expect(parseVehicleTypeIds(" , ,")).toEqual([])
  })

  test("boşlukları kırpar ve tekrarları atar", () => {
    expect(parseVehicleTypeIds("1,2,2, 3")).toEqual([1, 2, 3])
  })

  test("pozitif tamsayı olmayan parçaları atar", () => {
    expect(parseVehicleTypeIds("0,-1,abc,1.5,1e3, 7")).toEqual([7])
  })

  test(`en fazla ${MAX_VEHICLE_TYPE_IDS} kimlik döner`, () => {
    const raw = Array.from({ length: MAX_VEHICLE_TYPE_IDS + 50 }, (_, i) => String(i + 1)).join(",")
    const ids = parseVehicleTypeIds(raw)
    expect(ids).toHaveLength(MAX_VEHICLE_TYPE_IDS)
    expect(ids[0]).toBe(1)
    expect(ids.at(-1)).toBe(MAX_VEHICLE_TYPE_IDS)
  })

  test("tekrarlar sınırdan düşülmez", () => {
    const raw = ["1", ...Array.from({ length: MAX_VEHICLE_TYPE_IDS }, () => "1"), "2"].join(",")
    expect(parseVehicleTypeIds(raw)).toEqual([1, 2])
  })
})

describe("parsePositiveId", () => {
  test("geçerli kimliği döner", () => {
    expect(parsePositiveId("42")).toBe(42)
    expect(parsePositiveId(" 7 ")).toBe(7)
  })

  test("geçersiz girdide null döner", () => {
    for (const raw of [null, "", " ", "0", "-3", "1.5", "abc", "12abc", "1e3", "99999999999999999999"]) {
      expect(parsePositiveId(raw)).toBeNull()
    }
  })
})
