import { describe, expect, test } from "bun:test"

import { alignToHashWhenReady, HASH_ALIGN_WINDOW_MS, type HashAlignDeps } from "./hash-target-scroll"

function harness(initiallyPresent = false) {
  const calls: ScrollIntoViewOptions[] = []
  let present = initiallyPresent
  let mutate: (() => void) | null = null
  let input: (() => void) | null = null
  let timer: (() => void) | null = null
  let frameCb: (() => void) | null = null
  const log = { disconnected: 0, inputRemoved: 0, timerCleared: 0, frameCancelled: 0 }
  const deps: HashAlignDeps = {
    getTarget: () => (present ? { scrollIntoView: (o) => calls.push(o) } : null),
    observe: (cb) => {
      mutate = cb
      return () => {
        log.disconnected++
      }
    },
    requestFrame: (cb) => {
      frameCb = cb
      return 1
    },
    cancelFrame: () => {
      log.frameCancelled++
      frameCb = null
    },
    setTimer: (cb, ms) => {
      expect(ms).toBe(HASH_ALIGN_WINDOW_MS)
      timer = cb
      return 7
    },
    clearTimer: () => {
      log.timerCleared++
    },
    onUserInput: (cb) => {
      input = cb
      return () => {
        log.inputRemoved++
      }
    },
  }
  return {
    deps,
    calls,
    log,
    appear: () => {
      present = true
      mutate?.()
    },
    runFrame: () => frameCb?.(),
    fireInput: () => input?.(),
    fireTimer: () => timer?.(),
    observing: () => mutate !== null,
  }
}

describe("alignToHashWhenReady (#1195)", () => {
  test("hedef zaten varsa hiçbir şey kurmaz", () => {
    const h = harness(true)
    alignToHashWhenReady("x", h.deps)
    expect(h.observing()).toBe(false)
    expect(h.calls).toHaveLength(0)
  })

  test("hedef sonradan gelince bir kez anlık hizalar ve temizler", () => {
    const h = harness()
    alignToHashWhenReady("x", h.deps)
    h.appear()
    h.appear()
    h.runFrame()
    expect(h.calls).toEqual([{ block: "start", behavior: "instant" }])
    expect(h.log.disconnected).toBe(1)
  })

  test("düğüm kare içinde değişirse yeni düğüme hizalar; hedef yoksa beklemeye devam eder", () => {
    const aligned: string[] = []
    let node: { name: string } | null = null
    let mutate: () => void = () => {}
    let frameCb: () => void = () => {}
    let stopped = 0
    alignToHashWhenReady("x", {
      getTarget: () => (node ? { scrollIntoView: () => aligned.push(node!.name) } : null),
      observe: (cb) => {
        mutate = cb
        return () => void stopped++
      },
      requestFrame: (cb) => {
        frameCb = cb
        return 1
      },
      cancelFrame: () => {},
      setTimer: () => 1,
      clearTimer: () => {},
      onUserInput: () => () => {},
    })
    node = { name: "eski" }
    mutate()
    node = { name: "yeni" }
    frameCb()
    expect(aligned).toEqual(["yeni"])
    expect(stopped).toBe(1)

    // hedef kare içinde kayboldu: hizalama yok, izleme sürer
    aligned.length = 0
    stopped = 0
    node = null
    alignToHashWhenReady("y", {
      getTarget: () => (node ? { scrollIntoView: () => aligned.push("y") } : null),
      observe: (cb) => {
        mutate = cb
        return () => void stopped++
      },
      requestFrame: (cb) => {
        frameCb = cb
        return 1
      },
      cancelFrame: () => {},
      setTimer: () => 1,
      clearTimer: () => {},
      onUserInput: () => () => {},
    })
    node = { name: "a" }
    mutate()
    node = null
    frameCb()
    expect(aligned).toHaveLength(0)
    expect(stopped).toBe(0)
  })

  test("kullanıcı girdisi beklemeyi keser", () => {
    const h = harness()
    alignToHashWhenReady("x", h.deps)
    h.fireInput()
    h.appear()
    h.runFrame()
    expect(h.calls).toHaveLength(0)
    expect(h.log.disconnected).toBe(1)
    expect(h.log.inputRemoved).toBe(1)
  })

  test("zaman aşımı beklemeyi keser", () => {
    const h = harness()
    alignToHashWhenReady("x", h.deps)
    h.fireTimer()
    expect(h.log.disconnected).toBe(1)
  })

  test("cleanup izlemeyi bırakır, bekleyen kareyi iptal eder", () => {
    const h = harness()
    const cleanup = alignToHashWhenReady("x", h.deps)
    h.appear()
    cleanup()
    cleanup()
    h.runFrame()
    expect(h.calls).toHaveLength(0)
    expect(h.log.disconnected).toBe(1)
    expect(h.log.frameCancelled).toBe(1)
  })

  test("alignIfPresent: hedef zaten varsa bir kare sonra hizalar ve temizler (#1207)", () => {
    const h = harness(true)
    alignToHashWhenReady("x", h.deps, { alignIfPresent: true })
    expect(h.calls).toHaveLength(0)
    h.runFrame()
    expect(h.calls).toEqual([{ block: "start", behavior: "instant" }])
    expect(h.log.disconnected).toBe(1)
  })

  test("alignIfPresent: kare öncesi kullanıcı girdisi hizalamayı engeller (#1207)", () => {
    const h = harness(true)
    alignToHashWhenReady("x", h.deps, { alignIfPresent: true })
    h.fireInput()
    h.runFrame()
    expect(h.calls).toHaveLength(0)
  })

  test("alignIfPresent: hedef sonradan gelirse yine bekler (#1207)", () => {
    const h = harness()
    alignToHashWhenReady("x", h.deps, { alignIfPresent: true })
    h.appear()
    h.runFrame()
    expect(h.calls).toHaveLength(1)
  })
})
