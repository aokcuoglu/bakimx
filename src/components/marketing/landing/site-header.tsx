"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { LandingHeader } from "./landing-header"

/**
 * Giriş gerektirmeyen sayfaların ortak üst bandı (#798). `src/app/(site)/layout.tsx`
 * render eder; layout istemci geçişlerinde yeniden mount olmadığı için bant
 * sayfadan sayfaya sabit kalır. Yol menü bağlantılarının hedefini ve telefon hapını seçer (/login kendine link vermez, #807).
 *
 * Yalnız ana sayfada (`/`) bant hero'nun ÜSTÜNE biner (#1531): sunucu HTML'i zaten
 * şeffaf varyantla gelir (LCP başlığı hidrasyona bağlı değil). Hero'nun alt kenarı
 * bandın alt kenarına ulaşınca bant katı beyaz/hairline stile geçer; o noktadan
 * sonra bandın altında beyaz içerik vardır ve şeffaf bant okunmaz olurdu. Bant
 * `fixed` olduğu için geçişte akış değişmez (CLS yok).
 */
export function SiteHeader() {
  const pathname = usePathname()
  const overlay = pathname === "/"
  const [pastHero, setPastHero] = useState(false)

  useEffect(() => {
    if (!overlay) return
    const hero = document.getElementById("hero")
    if (!hero) return
    const bandHeight = window.matchMedia("(max-width: 640px)").matches ? 58 : 68
    const observer = new IntersectionObserver(([entry]) => setPastHero(!entry.isIntersecting), {
      rootMargin: `-${bandHeight}px 0px 0px 0px`,
    })
    observer.observe(hero)
    return () => {
      observer.disconnect()
      setPastHero(false)
    }
  }, [overlay])

  return (
    <LandingHeader
      anchorBase={overlay ? "" : "/"}
      mobileAction={pathname === "/login" ? "trial" : "login"}
      overlay={overlay}
      solid={pastHero}
    />
  )
}
