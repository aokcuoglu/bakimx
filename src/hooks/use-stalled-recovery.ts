"use client"

import { useEffect, useState } from "react"
import { watchBranchClosedRecovery } from "@/lib/branches/branch-closed-boundary-recovery"

/**
 * Tam sayfa kurtarmayı (kapalı şube yönlendirmesi, sayfa yenileme) başlatır ve
 * gezinme iptal edilirse `true` döndürür (#1304, #1309): 4 sn sonra elle çıkış
 * sunulur, kilit yeniden kurulunca tek yeniden deneme yapılır.
 *
 * `recover` KARARLI olmalı (modül düzeyinde işlev); her render'da yeni bir işlev
 * efekti yeniden kurar ve kurtarmayı tekrar başlatır. `active=false` iken hiçbir şey yapmaz.
 */
export function useStalledRecovery(recover: () => boolean, active = true): boolean {
  const [stalled, setStalled] = useState(false)

  useEffect(() => {
    if (!active) return
    return watchBranchClosedRecovery({ recover, onStalled: () => setStalled(true) })
  }, [recover, active])

  return stalled
}
