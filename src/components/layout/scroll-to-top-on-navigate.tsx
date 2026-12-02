"use client"

import { Suspense, useEffect, useRef } from "react"
import { usePathname, useSearchParams } from "next/navigation"

import {
  alignToHashWhenReady,
  isHistoryTraversal,
  popstateLocation,
  setupFullLoadAlignment,
  shouldAlignOnNavigation,
  type DocumentLoadGate,
  type NavState,
} from "@/components/layout/hash-target-scroll"

function hashTargetId(): string {
  const { hash } = window.location
  let id = hash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // Bozuk kaçış dizisi: ham değerle dene.
  }
  return id
}

/** Bu belgede tam yükleme hizalaması bir kez denenir (#1207): giriş türü belge ömrü boyunca "navigate" kalır. */
const documentGate: DocumentLoadGate = { handled: false }

/**
 * Tam sayfa yüklemesi (#1207): doğrudan `/yol#bölüm` girişinde hedef hizalanmaz
 * ya da içerik gelince kaybolur. Yeniden yükleme / geri-ileri kendi kaydırma
 * geri yüklemesini yapar.
 */
function AlignHashOnFullLoad() {
  const firstMount = useRef<boolean | null>(null)
  useEffect(() => {
    const id = hashTargetId()
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
    return setupFullLoadAlignment({
      cell: firstMount,
      gate: documentGate,
      hash: id,
      navigationType: entry?.type,
      scrollY: window.scrollY,
      targetPresent: document.getElementById(id) !== null,
      align: () => alignToHashWhenReady(id, undefined, { alignIfPresent: true }),
    })
  }, [])
  return null
}

/** Yol ve sorgu değişimini tek yerde, tek popstate bayrağıyla yürütür (#892, #1195, #1207). */
function NavigationScroll() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const previous = useRef({ pathname, search, hash: "" })
  const historyTraversal = useRef<NavState | null>(null)

  useEffect(() => {
    const mark = () => {
      historyTraversal.current = popstateLocation(window.location.pathname, window.location.search)
    }
    window.addEventListener("popstate", mark)
    return () => window.removeEventListener("popstate", mark)
  }, [])

  useEffect(() => {
    const prev = previous.current
    const id = hashTargetId()
    previous.current = { pathname, search, hash: id }
    // Bayrak her çalışmada tüketilir: bayat kalıp sonraki gezintiyi yutmaz.
    // Yalnız bayrağı koyan adımın vardığı konumda geçerlidir (#1261).
    const traversal = isHistoryTraversal(historyTraversal.current, { pathname, search })
    historyTraversal.current = null
    const action = shouldAlignOnNavigation(prev, { pathname, search }, traversal, id, prev.hash)
    if (action === "top") window.scrollTo({ top: 0, left: 0, behavior: "instant" })
    else if (action === "wait-for-hash") return alignToHashWhenReady(id)
    else if (action === "align-hash") return alignToHashWhenReady(id, undefined, { alignIfPresent: true })
  }, [pathname, search])

  return null
}

/**
 * Liste → detay geçişinde sayfayı en üste alır (#892).
 *
 * Next `<Link>` kaydırma konumunu, sayfanın ilk öğesi görünür kaldığı sürece
 * korur. Segment `loading.tsx` yalnız kısa bir spinner çerçevesi çizdiği için
 * tarayıcı kaydırmayı o kısa sayfaya sıkıştırır (ör. 1527 → 43px); çerçeve
 * görünür sayıldığından Next en üste kaydırmaz ve içerik gelince konum
 * (kaydırma çapası yüzünden bazen daha da aşağı) korunur.
 *
 * `behavior: "instant"`: `html { scroll-behavior: smooth }` varsa düz `scrollTo`
 * yukarı doğru animasyon çizer ve konum geçişin sonunda bile 0 olmaz.
 *
 * Yalnız yol (`pathname`) değişince ve geçiş geri/ileri değilse çalışır:
 * - `?tab=`/filtre gibi arama parametresi geçişleri konumu korur,
 * - URL'de `#hash` varsa üste alınmaz; hedef henüz DOM'da değilse (loading.tsx
 *   önce commit olur, Next kaydırmayı o an tüketir) gelince bir kez hizalanır (#1195),
 * - tarayıcı geri'de Next listenin konumunu kendisi geri yükler.
 */
export function ScrollToTopOnNavigate() {
  return (
    <>
      <AlignHashOnFullLoad />
      <Suspense fallback={null}>
        <NavigationScroll />
      </Suspense>
    </>
  )
}
