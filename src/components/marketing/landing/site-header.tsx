"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { LandingHeader } from "./landing-header"

/** Bant yüksekliği (px); bunun altında bant her zaman görünür. */
const REVEAL_ZONE = 68
/** Yön değişimi için en az kaydırma farkı (px): titremeyi önler. */
const SCROLL_DELTA = 8

/**
 * Giriş gerektirmeyen sayfaların ortak üst bandı (#798). `src/app/(site)/layout.tsx`
 * render eder; layout istemci geçişlerinde yeniden mount olmadığı için bant
 * sayfadan sayfaya sabit kalır. Yol menü bağlantılarının hedefini ve telefon hapını seçer (/login kendine link vermez, #807).
 *
 * Yalnız ana sayfada (`/`) bant içeriğin ÜSTÜNE biner (#1531): sunucu HTML'i zaten
 * overlay varyantla gelir (LCP başlığı hidrasyona bağlı değil). Aşağı kaydırınca
 * gizlenir, yukarı kaydırınca (ve sayfa başında, ve odak bandın içindeyken)
 * görünür. Yalnız `transform` değiştiği için akış kaymaz (CLS yok).
 */
export function SiteHeader() {
  const pathname = usePathname()
  const overlay = pathname === "/"
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    if (!overlay) return
    let lastY = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (y < REVEAL_ZONE) {
        setHidden(false)
        lastY = y
        return
      }
      const delta = y - lastY
      if (Math.abs(delta) < SCROLL_DELTA) return
      lastY = y
      // Klavye odağı bandın içindeyken gizleme (odaklı öğe görünür kalmalı).
      const header = document.querySelector("header")
      if (delta > 0 && header?.contains(document.activeElement)) return
      setHidden(delta > 0)
    }
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && document.querySelector("header")?.contains(event.target)) setHidden(false)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    document.addEventListener("focusin", onFocusIn)
    return () => {
      window.removeEventListener("scroll", onScroll)
      document.removeEventListener("focusin", onFocusIn)
      setHidden(false)
    }
  }, [overlay])

  return (
    <LandingHeader
      anchorBase={overlay ? "" : "/"}
      mobileAction={pathname === "/login" ? "trial" : "login"}
      overlay={overlay}
      hidden={hidden}
    />
  )
}
