import { describe, expect, test } from "bun:test"
import { RELOAD_STALL_MS, scheduleReload } from "./reload-with-stall"
import { BRANCH_CLOSED_FALLBACK_MS } from "@/lib/branches/branch-closed-boundary-recovery"

type Timer = { fn: () => void; at: number; cancelled: boolean; fired: boolean }

function scheduler() {
  const timers: Timer[] = []
  let now = 0
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => {
      const t: Timer = { fn, at: now + ms, cancelled: false, fired: false }
      timers.push(t)
      return t
    },
    clearTimer: (handle: unknown) => {
      ;(handle as Timer).cancelled = true
    },
    advance(ms: number) {
      now += ms
      for (;;) {
        const due = timers
          .filter((t) => !t.cancelled && !t.fired && t.at <= now)
          .sort((a, b) => a.at - b.at)[0]
        if (!due) return
        due.fired = true
        due.fn()
      }
    },
  }
}

describe("scheduleReload (#1345)", () => {
  test("bekleme sonunda yeniler; sayfa gitmezse stallMs sonra onStalled", () => {
    const s = scheduler()
    let reloads = 0
    let stalled = 0
    scheduleReload({
      reload: () => reloads++,
      onStalled: () => stalled++,
      holdMs: 780,
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    s.advance(779)
    expect(reloads).toBe(0)
    s.advance(1)
    expect(reloads).toBe(1)
    s.advance(RELOAD_STALL_MS - 1)
    expect(stalled).toBe(0)
    s.advance(1)
    expect(stalled).toBe(1)
    // Kendiliğinden ikinci yenileme yok: "Kal" diyen kullanıcı yeniden zorlanmaz.
    s.advance(60_000)
    expect(reloads).toBe(1)
    expect(stalled).toBe(1)
  })

  test("varsayılan takılma süresi kapalı-şube yedeğiyle aynı", () => {
    expect(RELOAD_STALL_MS).toBe(BRANCH_CLOSED_FALLBACK_MS)
  })

  test("iptal yenilemeden önce: iki zamanlayıcı da çalışmaz", () => {
    const s = scheduler()
    let reloads = 0
    let stalled = 0
    const cancel = scheduleReload({
      reload: () => reloads++,
      onStalled: () => stalled++,
      holdMs: 80,
      stallMs: 4000,
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    cancel()
    s.advance(10_000)
    expect(reloads).toBe(0)
    expect(stalled).toBe(0)
    expect(s.timers.every((t) => t.cancelled)).toBe(true)
  })

  test("iptal yenilemeden sonra: takılma zamanlayıcısı da temizlenir", () => {
    const s = scheduler()
    let stalled = 0
    const cancel = scheduleReload({
      reload: () => {},
      onStalled: () => stalled++,
      holdMs: 80,
      stallMs: 4000,
      setTimer: s.setTimer,
      clearTimer: s.clearTimer,
    })
    s.advance(80)
    expect(s.timers).toHaveLength(2)
    cancel()
    s.advance(10_000)
    expect(stalled).toBe(0)
    expect(s.timers[1].cancelled).toBe(true)
  })
})
