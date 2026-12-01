import { afterEach, describe, expect, test } from "bun:test"
import {
  createBranchClosedRecovery,
  isBranchClosedBody,
  isBranchClosedResponse,
} from "./branch-closed-fetch"

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

function stubFetch(make: () => Response) {
  let calls = 0
  globalThis.fetch = (async () => {
    calls++
    return make()
  }) as unknown as typeof fetch
  return () => calls
}

const closed = () => Response.json({ code: "branch_closed", error: "x" }, { status: 403 })
const SENTINEL = Symbol("settled-first")
const settles = (p: Promise<unknown>) =>
  Promise.race([p.then(() => "settled"), new Promise((r) => setTimeout(() => r(SENTINEL), 20))])

describe("isBranchClosedBody", () => {
  test("yalnız code=branch_closed", () => {
    expect(isBranchClosedBody({ code: "branch_closed" })).toBe(true)
    expect(isBranchClosedBody({ code: "plan_locked" })).toBe(false)
    expect(isBranchClosedBody(null)).toBe(false)
    expect(isBranchClosedBody("branch_closed")).toBe(false)
  })
})

describe("isBranchClosedResponse", () => {
  test("403 + code true, gövde okunabilir kalır", async () => {
    const res = closed()
    expect(await isBranchClosedResponse(res)).toBe(true)
    expect((await res.json()).code).toBe("branch_closed")
  })
  test("403 plan_locked false", async () => {
    expect(await isBranchClosedResponse(Response.json({ code: "plan_locked" }, { status: 403 }))).toBe(false)
  })
  test("403 JSON olmayan false", async () => {
    expect(await isBranchClosedResponse(new Response("nope", { status: 403 }))).toBe(false)
  })
  test("200 ile code false", async () => {
    expect(await isBranchClosedResponse(Response.json({ code: "branch_closed" }, { status: 200 }))).toBe(false)
  })
})

describe("createBranchClosedRecovery", () => {
  test("200/500/403-diğer yanıtlar dokunulmadan geçer", async () => {
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u))
    for (const status of [200, 500, 403]) {
      stubFetch(() => Response.json({ code: "other" }, { status }))
      const res = await r.fetch("/api/x")
      expect(res.status).toBe(status)
    }
    expect(urls).toHaveLength(0)
    expect(r.isRecovering()).toBe(false)
  })

  test("branch_closed: bir kez / ye gider, söz çözülmez", async () => {
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u))
    stubFetch(closed)
    expect(await settles(r.fetch("/api/x"))).toBe(SENTINEL)
    expect(urls).toEqual(["/"])
  })

  test("eşzamanlı üç branch_closed tek yönlendirme", async () => {
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u))
    stubFetch(closed)
    await settles(Promise.all([r.fetch("/a"), r.fetch("/b"), r.fetch("/c")]))
    expect(urls).toEqual(["/"])
  })

  test("kurtarma sonrası çağrı ağa gitmez", async () => {
    const r = createBranchClosedRecovery(() => {})
    const calls = stubFetch(closed)
    await settles(r.fetch("/a"))
    const before = calls()
    expect(await settles(r.fetch("/b"))).toBe(SENTINEL)
    expect(calls()).toBe(before)
    expect(r.recover()).toBe(false)
  })
})
