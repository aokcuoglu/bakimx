import { afterEach, describe, expect, test } from "bun:test"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "./branch-open"
import {
  BRANCH_CLOSED_REARM_MS,
  branchFetchErrorMessage,
  createBranchClosedRecovery,
  isBranchClosedBody,
  isBranchClosedSessionError,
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

/** bun test'te `window` yok; tarayıcı yolunu sınamak için açıkça tarayıcı de. */
const browser = { isServer: () => false }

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
    const r = createBranchClosedRecovery((u) => urls.push(u), browser)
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
    const r = createBranchClosedRecovery((u) => urls.push(u), browser)
    stubFetch(closed)
    expect(await settles(r.fetch("/api/x"))).toBe(SENTINEL)
    expect(urls).toEqual(["/"])
  })

  test("eşzamanlı üç branch_closed tek yönlendirme", async () => {
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u), browser)
    stubFetch(closed)
    await settles(Promise.all([r.fetch("/a"), r.fetch("/b"), r.fetch("/c")]))
    expect(urls).toEqual(["/"])
  })

  test("kurtarma sonrası çağrı ağa gitmez", async () => {
    const r = createBranchClosedRecovery(() => {}, browser)
    const calls = stubFetch(closed)
    await settles(r.fetch("/a"))
    const before = calls()
    expect(await settles(r.fetch("/b"))).toBe(SENTINEL)
    expect(calls()).toBe(before)
    expect(r.recover()).toBe(false)
  })

  test("reddedilen fetch yönlendirmeden reddedilir", async () => {
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u), browser)
    globalThis.fetch = (async () => {
      throw new DOMException("aborted", "AbortError")
    }) as unknown as typeof fetch
    await expect(r.fetch("/a")).rejects.toThrow("aborted")
    expect(urls).toHaveLength(0)
    expect(r.isRecovering()).toBe(false)
  })

  test("gezinme iptal edilirse kilit yeniden kurulur, bekleyenler reddedilir", async () => {
    const urls: string[] = []
    let fire: () => void = () => {}
    let delay = 0
    const r = createBranchClosedRecovery((u) => urls.push(u), {
      ...browser,
      setTimer: (fn, ms) => {
        fire = fn
        delay = ms
      },
    })
    stubFetch(closed)
    const p1 = r.fetch("/a")
    const p2 = r.fetch("/b")
    const outcomes = Promise.allSettled([p1, p2])
    expect(await settles(outcomes)).toBe(SENTINEL) // zamanlayıcıdan önce reddedilmez
    expect(delay).toBe(BRANCH_CLOSED_REARM_MS)
    expect(r.isRecovering()).toBe(true)
    fire()
    expect(r.isRecovering()).toBe(false)
    for (const o of await outcomes) {
      expect(o.status).toBe("rejected")
      expect((o as PromiseRejectedResult).reason.message).toBe(BRANCH_CLOSED_SESSION_MESSAGE)
    }
    const p3 = r.fetch("/c")
    expect(await settles(p3)).toBe(SENTINEL)
    expect(urls).toEqual(["/", "/"])
    fire()
    await expect(p3).rejects.toThrow(BRANCH_CLOSED_SESSION_MESSAGE)
  })

  test("sunucuda (window yok) düz geçiş: branch_closed olduğu gibi döner, kilit alınmaz", async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window")
    Reflect.deleteProperty(globalThis, "window")
    try {
      const urls: string[] = []
      let timers = 0
      const r = createBranchClosedRecovery((u) => urls.push(u), { setTimer: () => { timers++ } })
      const calls = stubFetch(closed)
      const first = await settles(r.fetch("/a"))
      expect(first).toBe("settled")
      const res = await r.fetch("/b")
      expect(res.status).toBe(403)
      expect((await res.json()).code).toBe("branch_closed")
      expect(calls()).toBe(2)
      expect(urls).toHaveLength(0)
      expect(timers).toBe(0)
      expect(r.isRecovering()).toBe(false)
    } finally {
      if (previous) Object.defineProperty(globalThis, "window", previous)
    }
  })

  test("isServer() true iken tarayıcı varsayılanı da devre dışı", async () => {
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u), { isServer: () => true })
    stubFetch(closed)
    expect((await r.fetch("/a")).status).toBe(403)
    expect(urls).toHaveLength(0)
    expect(r.isRecovering()).toBe(false)
  })
})

describe("isBranchClosedSessionError / branchFetchErrorMessage (#1303)", () => {
  test("yalnız kurtarma metniyle kurulmuş Error", () => {
    expect(isBranchClosedSessionError(new Error(BRANCH_CLOSED_SESSION_MESSAGE))).toBe(true)
    for (const v of [
      new TypeError("Failed to fetch"),
      new Error("x"),
      BRANCH_CLOSED_SESSION_MESSAGE,
      null,
      undefined,
      { message: BRANCH_CLOSED_SESSION_MESSAGE },
    ]) {
      expect(isBranchClosedSessionError(v)).toBe(false)
    }
  })

  test("kurtarma metni ya da yedek; yabancı mesaj sızmaz", () => {
    expect(branchFetchErrorMessage(new Error(BRANCH_CLOSED_SESSION_MESSAGE), "Kaydedilemedi")).toBe(
      BRANCH_CLOSED_SESSION_MESSAGE,
    )
    expect(branchFetchErrorMessage(new TypeError("Failed to fetch"), "Kaydedilemedi")).toBe("Kaydedilemedi")
    expect(branchFetchErrorMessage(undefined, "Kaydedilemedi")).toBe("Kaydedilemedi")
  })

  test("yeniden kurulumda bekleyen çağrının reddi predicate'i karşılar", async () => {
    let rearm: (() => void) | undefined
    const recovery = createBranchClosedRecovery(() => {}, {
      ...browser,
      setTimer: (fn) => {
        rearm = fn
        return 0
      },
    })
    stubFetch(closed)
    const first = recovery.fetch("/api/x")
    const firstOutcome = first.catch((e: unknown) => e)
    await settles(first)
    const held = recovery.fetch("/api/y").catch((e: unknown) => e)
    rearm?.()
    for (const err of [await held, await firstOutcome]) {
      expect(isBranchClosedSessionError(err)).toBe(true)
      expect(branchFetchErrorMessage(err, "yedek")).toBe(BRANCH_CLOSED_SESSION_MESSAGE)
    }
  })
})
