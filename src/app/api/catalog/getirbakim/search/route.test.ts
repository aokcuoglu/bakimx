import { afterEach, beforeEach, expect, mock, test } from "bun:test"

mock.module("server-only", () => ({}))
mock.module("@/lib/parts/getirbakim/guard", () => ({
  getirbakimRouteGuard: async () => ({ workshopId: "w1" }),
}))

import { resetGetirbakimCache } from "@/lib/parts/getirbakim/cache"
import { resetGetirbakimProvider } from "@/lib/parts/getirbakim/provider"

const realFetch = globalThis.fetch
const savedEnv = {
  provider: process.env.GETIRBAKIM_PROVIDER,
  key: process.env.GETIRBAKIM_API_KEY,
  url: process.env.GETIRBAKIM_API_URL,
}

beforeEach(() => {
  process.env.GETIRBAKIM_PROVIDER = "http"
  process.env.GETIRBAKIM_API_KEY = "sk_test_key_0123456789"
  process.env.GETIRBAKIM_API_URL = "https://getirbakim.example"
  resetGetirbakimProvider()
  resetGetirbakimCache()
})

afterEach(() => {
  globalThis.fetch = realFetch
  for (const [name, value] of [
    ["GETIRBAKIM_PROVIDER", savedEnv.provider],
    ["GETIRBAKIM_API_KEY", savedEnv.key],
    ["GETIRBAKIM_API_URL", savedEnv.url],
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  resetGetirbakimProvider()
  resetGetirbakimCache()
})

const request = () => new Request("http://localhost/api/catalog/getirbakim/search?q=balata")

test("sağlayıcıya ulaşılamazsa 200 + unavailable:true, anahtar yanıta girmez (#1155)", async () => {
  const { GET } = await import("./route")
  globalThis.fetch = (async () => new Response("{}", { status: 401 })) as typeof fetch
  const res = await GET(request())
  expect(res.status).toBe(200)
  const text = await res.text()
  expect(JSON.parse(text)).toEqual({ products: [], unavailable: true })
  expect(text).not.toContain("sk_test_key")
})

test("başarılı boş sonuçta unavailable alanı yoktur (#1155)", async () => {
  const { GET } = await import("./route")
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ products: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch
  const res = await GET(request())
  expect(await res.json()).toEqual({ products: [] })
})

test("dış çağrı kapının atölye kimliğini taşır; sorgudaki workshopId onu değiştiremez (#1205)", async () => {
  const { GET } = await import("./route")
  const seen: { url: string; customer: string | null }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), customer: new Headers(init?.headers).get("X-Partner-Customer-Id") })
    return new Response(JSON.stringify({ products: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }) as typeof fetch

  await GET(new Request("http://localhost/api/catalog/getirbakim/search?q=balata&workshopId=other"))

  expect(seen).toHaveLength(1)
  expect(seen[0].customer).toBe("w1")
  expect(seen[0].url).not.toContain("other")
})
