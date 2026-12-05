import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { COLLECTION_LIST_ORDER, OPEN_RECEIVABLE_ORDER } from "@/lib/cashbox/list-order"

describe("kasa liste sıralaması (#1480)", () => {
  test("zaman damgasından sonra id ikinci anahtar", () => {
    expect(COLLECTION_LIST_ORDER).toEqual([{ paymentDate: "desc" }, { id: "desc" }])
    expect(OPEN_RECEIVABLE_ORDER).toEqual([{ createdAt: "desc" }, { id: "desc" }])
  })

  test("dışa aktarmanın kullandığı sorgular bu sıralamayı kullanır", () => {
    const src = readFileSync("src/lib/cashbox/queries.ts", "utf8")
    const body = (name: string) => {
      const start = src.indexOf(`export async function ${name}(`)
      const next = src.indexOf("\nexport ", start + 1)
      return src.slice(start, next === -1 ? undefined : next)
    }
    expect(body("getCollections")).toContain("orderBy: COLLECTION_LIST_ORDER")
    expect(body("getOpenReceivables")).toContain("orderBy: OPEN_RECEIVABLE_ORDER")
  })
})
