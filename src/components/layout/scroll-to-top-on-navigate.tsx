"use client"

import { useEffect, useRef } from "react"
import { Suspense } from "react"
import { usePathname, useSearchParams } from "next/navigation"

import { alignToHashWhenReady } from "@/components/layout/hash-target-scroll"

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

/**
 * Tam sayfa yüklemesi (#1207): doğrudan `/yol#bölüm` girişinde Next hedefi
 * hizalamaz ya da içerik gelince kayıp olur. Yeniden yükleme / geri-ileri
 * kendi kaydırma geri yüklemesini yapar → yalnız `navigate` türünde hizalarız.
 */
function AlignHashOnFullLoad() {
  useEffect(() => {
    const id = hashTargetId()
    if (!id) return
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[]
    if (entry && entry.type !== "navigate") return
    return alignToHashWhenReady(id, undefined, { alignIfPresent: true })
  }, [])
  return null
}

/**
 * Aynı yolda yalnız sorgu(+hash) değişimi (#1207). `useSearchParams` için
 * Suspense sınırı gerekir; geri/ileri geçişinde tarayıcı konumu kendisi yönetir.
 */
function AlignHashOnQueryChange() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const previous = useRef({ pathname, search })
  const historyTraversal = useRef(false)

  useEffect(() => {
    const mark = () => {
      historyTraversal.current = true
    }
    window.addEventListener("popstate", mark)
    return () => window.removeEventListener("popstate", mark)
  }, [])

  useEffect(() => {
    const last = previous.current
    previous.current = { pathname, search }
    // Yol değişimini ScrollToTopOnNavigate yürütür.
    if (last.pathname !== pathname || last.search === search) return
    if (historyTraversal.current) {
      historyTraversal.current = false
      return
    }
    const id = hashTargetId()
    if (!id) return
    return alignToHashWhenReady(id, undefined, { alignIfPresent: true })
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
  const pathname = usePathname()
  const previous = useRef(pathname)
  const historyTraversal = useRef(false)

  useEffect(() => {
    const mark = () => {
      historyTraversal.current = true
    }
    window.addEventListener("popstate", mark)
    return () => window.removeEventListener("popstate", mark)
  }, [])

  useEffect(() => {
    if (previous.current === pathname) return
    previous.current = pathname
    if (historyTraversal.current) {
      historyTraversal.current = false
      return
    }
    // `#bölüm` bağlantısında üste almak hedefi bozar. Hedef yüklenme ekranı
    // yüzünden henüz yoksa Next kaydırmayı tüketmiştir: gelince biz hizalarız.
    const id = hashTargetId()
    if (id) return alignToHashWhenReady(id)
    window.scrollTo({ top: 0, left: 0, behavior: "instant" })
  }, [pathname])

  return (
    <>
      <AlignHashOnFullLoad />
      <Suspense fallback={null}>
        <AlignHashOnQueryChange />
      </Suspense>
    </>
  )
}
