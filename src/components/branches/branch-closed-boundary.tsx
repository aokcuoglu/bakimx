"use client"

import { useEffect, useRef, useState } from "react"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { Button } from "@/components/ui/button"
import { BRANCH_CLOSED_DIGEST, BRANCH_CLOSED_REDIRECT_MESSAGE } from "@/lib/branches/branch-open"
import { watchBranchClosedRecovery } from "@/lib/branches/branch-closed-boundary-recovery"
import { recoverFromBranchClosed } from "@/lib/branches/branch-closed-fetch"

/** Hata sınırlarının ortak ayrımı: üretimde yalnız `digest` korunur (#1210). */
export function isBranchClosedError(error: { digest?: string }): boolean {
  return error.digest === BRANCH_CLOSED_DIGEST
}

/**
 * Kapalı şube hatası için ortak sınır gövdesi. Tam sayfa yükleme `(app)/layout.tsx`'in
 * kapalı şube kurtarmasını çalıştırır (`/` rol ana sayfasına gider). `branchFetch` ile
 * aynı kilidi paylaşır: bir fetch kurtarmayı zaten başlattıysa ikinci gezinme yapılmaz (#1294).
 * Gezinme iptal edilirse ya da kilit başkasındaysa kullanıcı dönen göstergede kalmaz (#1304):
 * 4 sn sonra "Ana sayfaya git" düğmesi çıkar ve kilit yeniden kurulunca tek yeniden deneme
 * yapılır. Düğme düz `<a>`dır; `next/link` yumuşak gezinmesi layout kurtarmasını çalıştırmaz.
 */
export function BranchClosedBoundary() {
  const [stalled, setStalled] = useState(false)
  const exitRef = useRef<HTMLAnchorElement>(null)

  useEffect(
    () =>
      watchBranchClosedRecovery({
        recover: () => recoverFromBranchClosed(),
        onStalled: () => setStalled(true),
      }),
    [],
  )

  useEffect(() => {
    if (stalled) exitRef.current?.focus()
  }, [stalled])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 sm:px-6 text-center">
      <div role="status" aria-live="polite" className="space-y-1">
        <h1 className="text-lg font-semibold text-foreground">Çalıştığınız şube kapatıldı</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{BRANCH_CLOSED_REDIRECT_MESSAGE}</p>
        {stalled ? (
          <p className="max-w-sm text-sm text-muted-foreground">
            Yönlendirme tamamlanmadı. Devam etmek için düğmeyi kullanın.
          </p>
        ) : null}
      </div>
      {stalled ? (
        <Button asChild variant="navy">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- tam sayfa yükleme şart: layout'un kapalı şube kurtarması yalnız böyle çalışır (#1304) */}
          <a ref={exitRef} href="/">Ana sayfaya git</a>
        </Button>
      ) : (
        <div aria-hidden="true">
          <BrandSpinner size={40} />
        </div>
      )}
    </div>
  )
}
