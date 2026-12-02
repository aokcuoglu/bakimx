import { test, expect } from "bun:test"
import { buildModelQuery, searchModels } from "./model-search"

test("base query filters by brandId, caps at 100, orders by name", () => {
  expect(buildModelQuery({ brandId: 2 })).toEqual({
    where: { brandId: 2 },
    select: { id: true, name: true },
    take: 100,
    orderBy: { name: "asc" },
  })
})

test("adds case-insensitive name contains when q present", () => {
  const q = buildModelQuery({ brandId: 2, q: "corsa" })
  expect(q.where).toEqual({ brandId: 2, name: { contains: "corsa", mode: "insensitive" } })
})

test("ignores blank q and clamps limit to 200", () => {
  const q = buildModelQuery({ brandId: 2, q: "   ", limit: 9999 })
  expect(q.where).toEqual({ brandId: 2 })
  expect(q.take).toBe(200)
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
