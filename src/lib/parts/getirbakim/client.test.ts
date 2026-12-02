import { afterEach, beforeEach, expect, test } from "bun:test"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"
import {
  fetchGetirbakimProducts,
  getirbakimSearchView,
  isGetirbakimGateLocked,
  resetGetirbakimGateCache,
} from "./client"
import type { GetirbakimProduct } from "./types"

const realFetch = globalThis.fetch

beforeEach(resetGetirbakimGateCache)
afterEach(() => {
  globalThis.fetch = realFetch
  resetGetirbakimGateCache()
})

function stub(res: () => Response | Promise<Response>) {
  globalThis.fetch = (async () => res()) as typeof fetch
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

test("403 yapışkan locked: sonraki çağrı ağa gitmez", async () => {
  stub(() => json({ code: "feature_locked" }, 403))
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "locked" })
  expect(isGetirbakimGateLocked()).toBe(true)
  globalThis.fetch = (async () => {
    throw new Error("çağrılmamalı")
  }) as typeof fetch
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "locked" })
})

test("5xx, ağ hatası ve unavailable bayrağı unavailable olur, kapıyı kilitlemez (#1155)", async () => {
  stub(() => json({}, 500))
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "unavailable" })

  globalThis.fetch = (async () => {
    throw new TypeError("network")
  }) as typeof fetch
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "unavailable" })

  stub(() => json({ products: [], unavailable: true }))
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "unavailable" })

  expect(isGetirbakimGateLocked()).toBe(false)
})

test("başarılı boş sonuç ok kalır", async () => {
  stub(() => json({ products: [] }))
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "ok", data: [] })
})

test("kurtarma reddi session_closed olur: unavailable değil, kapıyı kilitlemez (#1322)", async () => {
  globalThis.fetch = (async () => {
    throw new Error(BRANCH_CLOSED_SESSION_MESSAGE)
  }) as typeof fetch
  expect(await fetchGetirbakimProducts({ q: "balata" })).toEqual({ status: "session_closed" })
  expect(isGetirbakimGateLocked()).toBe(false)
})

test("getirbakimSearchView: dört durumun yüzey eşlemesi (#1345)", () => {
  const product = { id: "p1" } as unknown as GetirbakimProduct
  expect(getirbakimSearchView({ status: "ok", data: [product] })).toEqual({
    products: [product],
    locked: false,
    unavailable: false,
    sessionClosed: false,
  })
  expect(getirbakimSearchView({ status: "locked" })).toEqual({
    products: [],
    locked: true,
    unavailable: false,
    sessionClosed: false,
  })
  expect(getirbakimSearchView({ status: "unavailable" })).toEqual({
    products: [],
    locked: false,
    unavailable: true,
    sessionClosed: false,
  })
  // Oturum reddi "ulaşılamıyor" DEĞİL: kurtarma notu basılır.
  expect(getirbakimSearchView({ status: "session_closed" })).toEqual({
    products: [],
    locked: false,
    unavailable: false,
    sessionClosed: true,
  })
})
