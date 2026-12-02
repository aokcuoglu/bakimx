import { describe, expect, test } from "bun:test"
import { BRANCH_CLOSED_REARM_MS, createBranchClosedRecovery } from "./branch-closed-fetch"
import { BRANCH_CLOSED_FALLBACK_MS, watchBranchClosedRecovery } from "./branch-closed-boundary-recovery"

type Timer = { fn: () => void; ms: number; cancelled: boolean; fired: boolean }

function scheduler() {
  const timers: Timer[] = []
  let now = 0
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => {
      const t: Timer = { fn, ms: now + ms, cancelled: false, fired: false }
      timers.push(t)
      return t
    },
    clearTimer: (handle: unknown) => {
      ;(handle as Timer).cancelled = true
    },
    advance(ms: number) {
      now += ms
      const due = timers
        .filter((t) => !t.cancelled && !t.fired && t.ms <= now)
        .sort((a, b) => a.ms - b.ms)
      for (const t of due) {
        t.fired = true
        t.fn()
      }
    },
  }
}

describe("watchBranchClosedRecovery (#1304)", () => {
  test("recover true: 4 sn onStalled, 10 sn tek yeniden deneme (iptal edilen gezinme)", () => {
    const s = scheduler()
    let recovers = 0
    let stalled = 0
    watchBranchClosedRecovery({
      recover: () => (recovers++, true),
      onStalled: () => stalled++,
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    expect(recovers).toBe(1)
    expect(s.timers.map((t) => t.ms)).toEqual([BRANCH_CLOSED_FALLBACK_MS, BRANCH_CLOSED_REARM_MS])
    s.advance(BRANCH_CLOSED_FALLBACK_MS)
    expect(stalled).toBe(1)
    expect(recovers).toBe(1)
    s.advance(BRANCH_CLOSED_REARM_MS)
    expect(recovers).toBe(2)
    s.advance(BRANCH_CLOSED_REARM_MS * 3)
    expect(recovers).toBe(2)
  })

  test("false sonra true: 4 sn onStalled, 10 sn tek yeniden deneme, üçüncü yok", () => {
    const s = scheduler()
    const results = [false, true]
    let recovers = 0
    let stalled = 0
    watchBranchClosedRecovery({
      recover: () => results[recovers++] ?? true,
      onStalled: () => stalled++,
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    expect(s.timers.map((t) => t.ms)).toEqual([BRANCH_CLOSED_FALLBACK_MS, BRANCH_CLOSED_REARM_MS])
    s.advance(BRANCH_CLOSED_FALLBACK_MS)
    expect(stalled).toBe(1)
    expect(recovers).toBe(1)
    s.advance(BRANCH_CLOSED_REARM_MS)
    expect(recovers).toBe(2)
    s.advance(BRANCH_CLOSED_REARM_MS * 3)
    expect(recovers).toBe(2)
    expect(s.timers).toHaveLength(2)
  })

  test("false, false: ikinci denemeden sonra yeni zamanlayıcı kurulmaz", () => {
    const s = scheduler()
    let recovers = 0
    watchBranchClosedRecovery({
      recover: () => (recovers++, false),
      onStalled: () => {},
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    s.advance(BRANCH_CLOSED_REARM_MS * 3)
    expect(recovers).toBe(2)
    expect(s.timers).toHaveLength(2)
  })

  test("tetiklenmeden temizlik: ne onStalled ne yeniden deneme çalışır", () => {
    const s = scheduler()
    let recovers = 0
    let stalled = 0
    const cleanup = watchBranchClosedRecovery({
      recover: () => (recovers++, false),
      onStalled: () => stalled++,
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    cleanup()
    expect(s.timers.every((t) => t.cancelled)).toBe(true)
    s.advance(BRANCH_CLOSED_REARM_MS * 2)
    expect(stalled).toBe(0)
    expect(recovers).toBe(1)
  })

  test("gerçek kilitle: sınırın kendi gezinmesi iptal edilirse yeniden kurulunca tekrar gider", () => {
    const s = scheduler()
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u), {
      isServer: () => false,
      setTimer: s.setTimer,
    })
    watchBranchClosedRecovery({
      recover: r.recover,
      onStalled: () => {},
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    expect(urls).toEqual(["/"])
    s.advance(BRANCH_CLOSED_REARM_MS)
    expect(urls).toEqual(["/", "/"])
  })

  test("gerçek kilitle: kilit başkasındaysa yeniden kurulunca ikinci gezinme yapılır", () => {
    const s = scheduler()
    const urls: string[] = []
    const r = createBranchClosedRecovery((u) => urls.push(u), {
      isServer: () => false,
      setTimer: s.setTimer,
    })
    expect(r.recover()).toBe(true)
    watchBranchClosedRecovery({
      recover: r.recover,
      onStalled: () => {},
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    expect(urls).toEqual(["/"])
    s.advance(BRANCH_CLOSED_REARM_MS)
    expect(urls).toEqual(["/", "/"])
  })
})
