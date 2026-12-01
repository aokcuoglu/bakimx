import { describe, expect, test } from "bun:test"

import {
  alignToHashWhenReady,
  HASH_ALIGN_WINDOW_MS,
  isHistoryTraversal,
  popstateLocation,
  setupFullLoadAlignment,
  shouldAlignOnFullLoad,
  shouldAlignOnNavigation,
  type HashAlignDeps,
} from "./hash-target-scroll"

function harness(initiallyPresent = false, owns = false) {
  const calls: ScrollIntoViewOptions[] = []
  let present = initiallyPresent
  let laidOut = true
  let mutate: (() => void) | null = null
  let input: (() => void) | null = null
  let timer: (() => void) | null = null
  let frameCb: (() => void) | null = null
  const log = { disconnected: 0, inputRemoved: 0, timerCleared: 0, frameCancelled: 0 }
  const deps: HashAlignDeps = {
    ownsScroll: () => owns,
    getTarget: () =>
      present
        ? { scrollIntoView: (o) => calls.push(o), getClientRects: () => ({ length: laidOut ? 1 : 0 }) }
        : null,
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
    setLaidOut: (v: boolean) => {
      laidOut = v
      mutate?.()
    },
    runFrame: () => frameCb?.(),
    fireInput: () => input?.(),
    fireTimer: () => timer?.(),
    observing: () => mutate !== null,
    setOwns: (v: boolean) => {
      owns = v
    },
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

describe("gizli kaptaki hedef (#1263)", () => {
  test("hedef DOM'da ama yerleşimsiz (akışlı Suspense kabı): kaydırmaz, görününce hizalar", () => {
    const h = harness(true)
    h.setLaidOut(false)
    alignToHashWhenReady("x", h.deps, { alignIfPresent: true })
    h.runFrame()
    expect(h.calls).toHaveLength(0)
    expect(h.log.disconnected).toBe(0)
    h.setLaidOut(true)
    h.runFrame()
    expect(h.calls).toEqual([{ block: "start", behavior: "instant" }])
    expect(h.log.disconnected).toBe(1)
  })

  test("kare içinde gizlenirse hizalamayı tüketmez, sonra yine dener", () => {
    const h = harness(true)
    alignToHashWhenReady("x", h.deps, { alignIfPresent: true })
    h.setLaidOut(false)
    h.runFrame()
    expect(h.calls).toHaveLength(0)
    h.setLaidOut(true)
    h.runFrame()
    expect(h.calls).toHaveLength(1)
  })
})

describe("kendi kaydırmasını yöneten hedef (#1207)", () => {
  test("data-section sahibi hedefe dokunmaz (mevcut hedef)", () => {
    const h = harness(true, true)
    alignToHashWhenReady("odeme", h.deps, { alignIfPresent: true })
    expect(h.observing()).toBe(false)
    h.runFrame()
    expect(h.calls).toHaveLength(0)
  })

  test("hedef sonradan gelse de sahibi kaydırıyorsa hizalamaz", () => {
    const h = harness(false)
    alignToHashWhenReady("odeme", h.deps)
    h.setOwns(true)
    h.appear()
    h.runFrame()
    expect(h.calls).toHaveLength(0)
    expect(h.log.disconnected).toBe(1)
  })
})

describe("shouldAlignOnNavigation (#1207)", () => {
  const a = { pathname: "/settings/plans", search: "" }
  const q = { pathname: "/settings/plans", search: "x=1" }
  const other = { pathname: "/orders", search: "" }

  test("hash'siz sorgu değişimi dokunmaz", () => {
    expect(shouldAlignOnNavigation(a, q, false, "", "")).toBe("none")
  })
  test("sorgu+yeni hash hizalar", () => {
    expect(shouldAlignOnNavigation(a, q, false, "bolum", "")).toBe("align-hash")
    expect(shouldAlignOnNavigation(a, q, false, "bolum", "baska")).toBe("align-hash")
  })
  test("sorgu düşer, hash aynı kalır (ek özellik penceresi) dokunmaz", () => {
    expect(shouldAlignOnNavigation(q, a, false, "bolum", "bolum")).toBe("none")
  })
  test("yol değişimi: hash yoksa üst, varsa bekle", () => {
    expect(shouldAlignOnNavigation(a, other, false, "", "")).toBe("top")
    expect(shouldAlignOnNavigation(a, other, false, "bolum", "bolum")).toBe("wait-for-hash")
  })
  test("geri/ileri atlanır", () => {
    expect(shouldAlignOnNavigation(a, other, true, "bolum", "")).toBe("none")
    expect(shouldAlignOnNavigation(a, q, true, "bolum", "")).toBe("none")
  })
  test("popstate → yol değişimi → sorgu+hash hizalar (bayat bayrak yok)", () => {
    let traversal = true // popstate
    const run = (p: typeof a, n: typeof a, hash: string, prevHash: string) => {
      const r = shouldAlignOnNavigation(p, n, traversal, hash, prevHash)
      traversal = false // bileşen her çalışmada tüketir
      return r
    }
    expect(run(other, a, "", "")).toBe("none")
    expect(run(a, q, "bolum", "")).toBe("align-hash")
  })
})

describe("setupFullLoadAlignment (Strict Mode, #1207)", () => {
  const input = (over: Partial<Parameters<typeof setupFullLoadAlignment>[0]>) => ({
    cell: { current: null as boolean | null },
    gate: { handled: false },
    hash: "bolum",
    navigationType: "navigate",
    scrollY: 0,
    targetPresent: true,
    align: () => () => {},
    ...over,
  })

  test("setup → cleanup → setup: ikinci setup'ta da hizalama başlar", () => {
    const cell = { current: null as boolean | null }
    const gate = { handled: false }
    let starts = 0
    let stops = 0
    const align = () => {
      starts++
      return () => {
        stops++
      }
    }
    const cleanup1 = setupFullLoadAlignment(input({ cell, gate, align }))
    cleanup1?.()
    const cleanup2 = setupFullLoadAlignment(input({ cell, gate, align }))
    expect(starts).toBe(2)
    expect(stops).toBe(1)
    expect(cleanup2).toBeDefined()
  })

  test("belgede ikinci bileşen örneği hizalamaz", () => {
    const gate = { handled: false }
    let starts = 0
    const align = () => {
      starts++
      return () => {}
    }
    setupFullLoadAlignment(input({ gate, align }))
    setupFullLoadAlignment(input({ gate, align }))
    expect(starts).toBe(1)
  })

  test("reload'da hizalamaz", () => {
    let starts = 0
    setupFullLoadAlignment(
      input({ navigationType: "reload", align: () => (starts++, () => {}) }),
    )
    expect(starts).toBe(0)
  })
})

describe("shouldAlignOnFullLoad (#1207)", () => {
  const base = { hash: "x", navigationType: "navigate", firstMountOfDocument: true, scrollY: 0, targetPresent: true }
  test("temel durum hizalar", () => expect(shouldAlignOnFullLoad(base)).toBe(true))
  test("hash yoksa, reload/back_forward ise ya da belgede ilk mount değilse atlar", () => {
    expect(shouldAlignOnFullLoad({ ...base, hash: "" })).toBe(false)
    expect(shouldAlignOnFullLoad({ ...base, navigationType: "reload" })).toBe(false)
    expect(shouldAlignOnFullLoad({ ...base, navigationType: "back_forward" })).toBe(false)
    expect(shouldAlignOnFullLoad({ ...base, firstMountOfDocument: false })).toBe(false)
  })
  test("hedef var ve scrollY>0 ise atlar; hedef yoksa bekler", () => {
    expect(shouldAlignOnFullLoad({ ...base, scrollY: 40 })).toBe(false)
    expect(shouldAlignOnFullLoad({ ...base, scrollY: 40, targetPresent: false })).toBe(true)
  })
})

describe("isHistoryTraversal (#1261)", () => {
  const list = { pathname: "/orders", search: "" }
  const detail = { pathname: "/orders/1", search: "" }

  test("bayrak yok → geri/ileri değil", () => {
    expect(isHistoryTraversal(null, detail)).toBe(false)
  })

  test("gerçek geri/ileri: vardığı konum kayıtla eşleşir", () => {
    expect(isHistoryTraversal(popstateLocation("/orders/1", ""), detail)).toBe(true)
    expect(isHistoryTraversal(popstateLocation("/orders", "?tab=a"), { pathname: "/orders", search: "tab=a" })).toBe(true)
  })

  test("bayat bayrak (aynı URL'li adım, efekt çalışmadı) sonraki ileri gezintiyi yutmaz", () => {
    // Lightbox Geri ile kapandı: popstate konumu /orders idi, sonra sidebar /orders/1'e gitti.
    const stale = popstateLocation("/orders", "")
    const traversal = isHistoryTraversal(stale, detail)
    expect(traversal).toBe(false)
    expect(shouldAlignOnNavigation(list, detail, traversal, "", "")).toBe("top")
  })

  test("yalnız sorgu farkı da bayatlığı yakalar", () => {
    expect(isHistoryTraversal(popstateLocation("/orders", "?a=1"), { pathname: "/orders", search: "a=2" })).toBe(false)
  })

  test("popstateLocation sorguyu useSearchParams biçimine çevirir", () => {
    expect(popstateLocation("/x", "?a=1&b=2")).toEqual({ pathname: "/x", search: "a=1&b=2" })
    expect(popstateLocation("/x", "")).toEqual({ pathname: "/x", search: "" })
    expect(popstateLocation("/x", "?")).toEqual({ pathname: "/x", search: "" })
    // %20 ve + aynı biçime iner (URLSearchParams serileştirmesi, useSearchParams ile aynı yol)
    expect(popstateLocation("/x", "?q=a%20b").search).toBe("q=a+b")
    expect(popstateLocation("/x", "?q=a+b").search).toBe("q=a+b")
    // Tekrarlanan anahtar sırası korunur
    expect(popstateLocation("/x", "?a=1&a=2&b=3").search).toBe("a=1&a=2&b=3")
    // ASCII dışı karakter ham da kodlanmış da aynı sonuca iner
    expect(popstateLocation("/x", "?q=şube").search).toBe(popstateLocation("/x", "?q=%C5%9Fube").search)
  })
})
