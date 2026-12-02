import { test, expect } from "bun:test"
import { brandModelScanArgs, MODEL_SCAN_CAP, modelHintText, searchModels, WORKSHOP_MODEL_LIMIT } from "./model-search"

test("brandModelScanArgs reads one brand ordered by name under the scan cap", () => {
  expect(brandModelScanArgs(2)).toEqual({
    where: { brandId: 2 },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: MODEL_SCAN_CAP,
  })
})

test("workshop limit stays 100 (#1342)", () => {
  expect(WORKSHOP_MODEL_LIMIT).toBe(100)
})

const sample = [
  { id: 1, name: "C3 (FC_)" },
  { id: 2, name: "IBIZA" },
  { id: 3, name: "SANTA FÉ I (SM)" },
  { id: 4, name: "SCÉNIC II (JM0/1_)" },
]
const names = (q: string | undefined, limit = 200) => searchModels(sample, q, limit).models.map((m) => m.name)

test("searchModels folds accents and Turkish dotless i (#1308)", () => {
  expect(names("scenic")).toEqual(["SCÉNIC II (JM0/1_)"])
  expect(names("santa fe")).toEqual(["SANTA FÉ I (SM)"])
  expect(names("ibiza")).toEqual(["IBIZA"])
  expect(names("ıbıza")).toEqual(["IBIZA"])
})

test("searchModels ignores separators", () => {
  expect(names("c3")).toEqual(["C3 (FC_)"])
  expect(names("c 3")).toEqual(["C3 (FC_)"])
})

test("searchModels keeps order, slices to limit, reports hasMore", () => {
  expect(names(undefined)).toEqual(sample.map((m) => m.name))
  const r = searchModels(sample, undefined, 2)
  expect(r.models.map((m) => m.id)).toEqual([1, 2])
  expect(r.hasMore).toBe(true)
  expect(searchModels(sample, undefined, 4).hasMore).toBe(false)
})

test("searchModels reaches the 252nd model of a large brand", () => {
  const big = Array.from({ length: 252 }, (_, i) => ({ id: i, name: `MODEL ${String(i).padStart(3, "0")}` }))
  const all = searchModels(big, "", 200)
  expect(all.models).toHaveLength(200)
  expect(all.hasMore).toBe(true)
  expect(searchModels(big, "model 251", 200).models.map((m) => m.id)).toEqual([251])
})

test("modelHintText names the limit and only shows when truncated (#1342)", () => {
  expect(modelHintText(true, 5, 100)).toBe("İlk 100 model gösteriliyor. Daraltmak için yazın.")
  expect(modelHintText(true, 5, 200)).toContain("İlk 200 model")
  expect(modelHintText(false, 5, 100)).toBeNull()
  expect(modelHintText(true, 0, 100)).toBeNull()
})
