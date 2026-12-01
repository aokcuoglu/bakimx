"use client"

import { useEffect } from "react"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { USER_INACTIVE_DIGEST } from "@/lib/user-inactive"

/** Hata sınırlarının ayrımı: üretimde yalnız `digest` korunur (#1230). */
export function isUserInactiveError(error: { digest?: string }): boolean {
  return error.digest === USER_INACTIVE_DIGEST
}

/**
 * Tam sayfa yükleme `(app)/layout.tsx`'in pasif kullanıcı bilgi ekranını çalıştırır;
 * layout orada fırlatmaz, ekranı çizer — yeniden yükleme döngüsü olmaz.
 */
export function UserInactiveBoundary() {
  useEffect(() => {
    window.location.reload()
  }, [])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 sm:px-6 text-center">
      <div role="status" aria-live="polite" className="space-y-1">
        <h1 className="text-lg font-semibold text-foreground">Kullanıcı devre dışı</h1>
        <p className="max-w-sm text-sm text-muted-foreground">Taklit edilen kullanıcının hesabı devre dışı bırakıldı.</p>
      </div>
      <BrandSpinner size={40} label="" />
    </div>
  )
}
