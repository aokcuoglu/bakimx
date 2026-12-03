"use client"

import { useEffect, useRef } from "react"
import { AlertTriangle, Loader2 } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { BRANCH_CLOSED_REDIRECT_MESSAGE } from "@/lib/branches/branch-open"

/**
 * Kapalı-şube tam sayfa kurtarması sürerken satır içi durum (#1309/#1345, #1231):
 * önce "yönlendiriliyor", gezinme iptal edilirse elle çıkış bağlantısı. Kurtarmayı
 * çağıran `useStalledRecovery(recoverFromBranchClosed, active)` başlatır; `stalled`
 * onun dönüşüdür.
 */
export function BranchClosedRedirectStatus({ stalled }: { stalled: boolean }) {
  const linkRef = useRef<HTMLAnchorElement>(null)

  // FullPageRecovery ile aynı: takılma başladığında odak tek çıkış yoluna taşınır.
  useEffect(() => {
    if (stalled) linkRef.current?.focus()
  }, [stalled])

  if (!stalled) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {BRANCH_CLOSED_REDIRECT_MESSAGE}
      </p>
    )
  }
  return (
    <Alert variant="warning">
      <AlertTriangle />
      <AlertDescription className="space-y-2">
        <div>Çalıştığınız şube kapatıldı.</div>
        <div>Yönlendirme tamamlanmadı. Devam etmek için düğmeyi kullanın.</div>
        {/* Varsayılan boyut dokunma hedefi için. */}
        <Button asChild variant="outline">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- tam sayfa yükleme şart: layout'un kapalı şube kurtarması yalnız böyle çalışır (#1304) */}
          <a ref={linkRef} href="/">Ana sayfaya git</a>
        </Button>
      </AlertDescription>
    </Alert>
  )
}
