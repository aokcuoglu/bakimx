import { afterEach, expect, test } from "bun:test"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"
import { resetBakimxGateCache } from "./bakimx-client"
import { fetchPartNumberSources } from "./use-part-number-match"

/** #1381 — kapalı şube oturum reddi parça no eşleşme aramasında bayrak olarak yüzer. */

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  resetBakimxGateCache()
})

function stubFetch(handler: (url: string) => Response | Error) {
  const calls: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    const out = handler(url)
    if (out instanceof Error) throw out
    return out
  }) as typeof fetch
  return calls
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

test("her uç kapalı oturum reddi atarsa listeler boş, sessionClosed true", async () => {
  stubFetch(() => new Error(BRANCH_CLOSED_SESSION_MESSAGE))
  const r = await fetchPartNumberSources("ABC123", 5)
  expect(r).toEqual({ articles: [], stockParts: [], bakimxProducts: [], sessionClosed: true })
})

test("sıradan ağ hatası sessiz kalır: sessionClosed false", async () => {
  stubFetch(() => new Error("Failed to fetch"))
  const r = await fetchPartNumberSources("ABC123", 5)
  expect(r.sessionClosed).toBe(false)
  expect(r.articles).toEqual([])
})

test("vehicleTypeId null: TecDoc sorgulanmaz, kapalı oturum yine bildirilir", async () => {
  const calls = stubFetch(() => new Error(BRANCH_CLOSED_SESSION_MESSAGE))
  const r = await fetchPartNumberSources("ABC123", null)
  expect(r.sessionClosed).toBe(true)
  expect(calls.some((u) => u.includes("/api/tecdoc/articles/search"))).toBe(false)
})

test("200 yanıtlar veriyi geçirir, sessionClosed false", async () => {
  stubFetch((url) => {
    if (url.includes("/api/tecdoc/")) return json({ articles: [{ id: 1 }] })
    if (url.includes("/api/parts/search")) return json({ parts: [{ id: "p" }] })
    return json({ products: [] })
  })
  const r = await fetchPartNumberSources("ABC123", 5)
  expect(r.sessionClosed).toBe(false)
  expect(r.articles).toEqual([{ id: 1 }] as never)
  expect(r.stockParts).toEqual([{ id: "p" }] as never)
})

test("karışık: bir uç kapalı oturum reddeder, diğerleri veri döner", async () => {
  stubFetch((url) => {
    if (url.includes("/api/tecdoc/")) return new Error(BRANCH_CLOSED_SESSION_MESSAGE)
    if (url.includes("/api/parts/search")) return json({ parts: [{ id: "p" }] })
    return json({ products: [] })
  })
  const r = await fetchPartNumberSources("ABC123", 5)
  expect(r.sessionClosed).toBe(true)
  expect(r.articles).toEqual([])
  expect(r.stockParts).toEqual([{ id: "p" }] as never)
})
