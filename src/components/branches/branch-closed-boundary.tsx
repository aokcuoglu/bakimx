"use client"

import { FullPageRecovery } from "@/components/layout/full-page-recovery"
import { BRANCH_CLOSED_DIGEST, BRANCH_CLOSED_REDIRECT_MESSAGE } from "@/lib/branches/branch-open"
import { recoverFromBranchClosed } from "@/lib/branches/branch-closed-fetch"

/** Hata sınırlarının ortak ayrımı: üretimde yalnız `digest` korunur (#1210). */
export function isBranchClosedError(error: { digest?: string }): boolean {
  return error.digest === BRANCH_CLOSED_DIGEST
}

// Kararlı işlev: `useStalledRecovery` efekti her render'da yeniden kurmasın.
const recoverBranchClosed = () => recoverFromBranchClosed()

/**
 * Kapalı şube hatası için ortak sınır gövdesi. Tam sayfa yükleme `(app)/layout.tsx`'in
 * kapalı şube kurtarmasını çalıştırır (`/` rol ana sayfasına gider). `branchFetch` ile
 * aynı kilidi paylaşır: bir fetch kurtarmayı zaten başlattıysa ikinci gezinme yapılmaz (#1294).
 * Gezinme iptal edilirse ya da kilit başkasındaysa kullanıcı dönen göstergede kalmaz (#1304):
 * 4 sn sonra "Ana sayfaya git" düğmesi çıkar ve kilit yeniden kurulunca tek yeniden deneme
 * yapılır. Düğme düz `<a>`dır; `next/link` yumuşak gezinmesi layout kurtarmasını çalıştırmaz.
 */
export function BranchClosedBoundary() {
  return (
    <FullPageRecovery
      title="Çalıştığınız şube kapatıldı"
      message={BRANCH_CLOSED_REDIRECT_MESSAGE}
      recover={recoverBranchClosed}
      exitHref="/"
      exitLabel="Ana sayfaya git"
    />
  )
}
