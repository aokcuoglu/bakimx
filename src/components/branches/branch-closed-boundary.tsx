"use client"

import { useEffect } from "react"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { BRANCH_CLOSED_DIGEST, BRANCH_CLOSED_REDIRECT_MESSAGE } from "@/lib/branches/branch-open"
import { recoverFromBranchClosed } from "@/lib/branches/branch-closed-fetch"

/** Hata sınırlarının ortak ayrımı: üretimde yalnız `digest` korunur (#1210). */
export function isBranchClosedError(error: { digest?: string }): boolean {
  return error.digest === BRANCH_CLOSED_DIGEST
}

/**
 * Kapalı şube hatası için ortak sınır gövdesi. Tam sayfa yükleme `(app)/layout.tsx`'in
 * kapalı şube kurtarmasını çalıştırır (`/` rol ana sayfasına gider). `branchFetch` ile
 * aynı kilidi paylaşır: bir fetch kurtarmayı zaten başlattıysa ikinci gezinme yapılmaz (#1294).
 */
export function BranchClosedBoundary() {
  useEffect(() => {
    recoverFromBranchClosed()
  }, [])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 sm:px-6 text-center">
      <div role="status" aria-live="polite" className="space-y-1">
        <h1 className="text-lg font-semibold text-foreground">Çalıştığınız şube kapatıldı</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{BRANCH_CLOSED_REDIRECT_MESSAGE}</p>
      </div>
      <BrandSpinner size={40} label="" />
    </div>
  )
}
