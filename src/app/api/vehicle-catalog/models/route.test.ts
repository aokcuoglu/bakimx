import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { AccountDeactivatedError, UnauthenticatedError } from "@/lib/auth-errors"
import { BRANCH_CLOSED_SESSION_MESSAGE, BranchClosedError } from "@/lib/branches/branch-open"
import { modelSearchKey } from "@/lib/catalog/model-search"

let authError: Error | null
let findManyArgs: unknown[]
let fixtures: { id: number; name: string }[]

await installTransparentMock(mock, "@/lib/auth", {
  requireBranchAuth: async () => {
    if (authError) throw authError
    return { workshopId: "w1" }
  },
}, { beforeEach, afterAll })
mock.module("@/lib/db", () => ({
  prisma: {
    vehicleModel: {
      // Veritabanını taklit eder: marka + searchKey LIKE + ad sırası + take.
      findMany: async (args: {
        where: { searchKey?: { contains: string } }
        take: number
      }) => {
        findManyArgs.push(args)
        const key = args.where.searchKey?.contains
        return fixtures.filter((m) => !key || modelSearchKey(m.name).includes(key)).slice(0, args.take)
      },
    },
  },
}))

const { GET } = await import("./route")

const base = [
  { id: 1, name: "C3 (FC_)" },
  { id: 2, name: "IBIZA" },
  { id: 3, name: "SANTA FÉ I (SM)" },
  { id: 4, name: "SCÉNIC II (JM0/1_)" },
]
const get = (qs: string) => GET(new Request(`http://localhost/api/vehicle-catalog/models?${qs}`))
const names = async (qs: string) => ((await (await get(qs)).json()).models as { name: string }[]).map((m) => m.name)

beforeEach(() => {
  authError = null
  findManyArgs = []
  fixtures = base
})

describe("GET /api/vehicle-catalog/models (#1342)", () => {
  test("unauthenticated -> 401", async () => {
    authError = new UnauthenticatedError()
    expect((await get("brandId=1")).status).toBe(401)
  })

  test("deactivated seat -> 403", async () => {
    authError = new AccountDeactivatedError()
    expect((await get("brandId=1")).status).toBe(403)
  })

  test("closed-branch session -> 403 branch_closed", async () => {
    authError = new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE)
    const res = await get("brandId=1")
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe("branch_closed")
  })

  test("missing / invalid brandId -> 400", async () => {
    for (const qs of ["", "brandId=abc", "brandId=0"]) {
      const res = await get(qs)
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "brandId zorunludur" })
    }
  })

  test("folds accents and Turkish dotless i", async () => {
    expect(await names("brandId=1&q=scenic")).toEqual(["SCÉNIC II (JM0/1_)"])
    expect(await names("brandId=1&q=santa%20fe")).toEqual(["SANTA FÉ I (SM)"])
    expect(await names(`brandId=1&q=${encodeURIComponent("ıbıza")}`)).toEqual(["IBIZA"])
  })

  test("empty q returns the first 100 in order", async () => {
    fixtures = Array.from({ length: 150 }, (_, i) => ({ id: i + 1, name: `M${String(i).padStart(3, "0")}` }))
    const list = await names("brandId=1")
    expect(list).toHaveLength(100)
    expect(list[0]).toBe("M000")
    expect(list[99]).toBe("M099")
    expect((await (await get("brandId=1")).json()).hasMore).toBe(true)
  })

  test("a brand far beyond the old 2000-row scan cap is fully searchable (#1343)", async () => {
    fixtures = Array.from({ length: 5000 }, (_, i) => ({ id: i + 1, name: `MODEL ${String(i).padStart(4, "0")}` }))
    fixtures.push({ id: 9999, name: "ÇIKIŞ ÖZEL" })
    expect(await names("brandId=1&q=cikis%20ozel")).toEqual(["ÇIKIŞ ÖZEL"])
    expect(await names("brandId=1&q=model%204999")).toEqual(["MODEL 4999"])
  })

  test("response shape is { models, hasMore } and the read is brand-scoped, limit + 1, no scan cap", async () => {
    const body = await (await get("brandId=5")).json()
    expect(Object.keys(body)).toEqual(["models", "hasMore"])
    expect(findManyArgs).toHaveLength(1)
    expect(findManyArgs[0]).toMatchObject({ where: { brandId: 5 }, take: 101 })
  })

  test("overlong q is truncated, not rejected", async () => {
    expect((await get(`brandId=1&q=${"a".repeat(300)}`)).status).toBe(200)
  })
})
