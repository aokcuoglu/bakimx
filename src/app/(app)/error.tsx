"use client"

import { useEffect } from "react"
import Link from "next/link"
import { AlertTriangle, RotateCw } from "lucide-react"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { Button } from "@/components/ui/button"
import { BRANCH_CLOSED_DIGEST, BRANCH_CLOSED_WRITE_MESSAGE } from "@/lib/branches/branch-open"
import { isChunkLoadError, reloadOnceForChunkError } from "@/lib/chunk-error"

/**
 * App-segment error boundary. Catches uncaught errors from pages and server
 * actions (e.g. the read-only impersonation write-guard) and renders a clean
 * message instead of a crash. In dev, Next still shows its overlay on top.
 *
 * Deploy sonrası bayat chunk hatasını yakalarsa sayfayı bir kez yeniler
 * (cache/history temizlemeye gerek kalmadan kurtarır).
 *
 * Kapalı şube (#1210): üretimde Next iletiyi gizler ama `digest`'i korur. Yumuşak
 * gezinme ve server action'larda layout yeniden render olmadığından kurtarma
 * burada: tam sayfa yükleme `(app)/layout.tsx`'in kapalı şube kararını çalıştırır.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const branchClosed = error.digest === BRANCH_CLOSED_DIGEST

  useEffect(() => {
    if (branchClosed) {
      window.location.replace("/")
      return
    }
    if (isChunkLoadError(error) && reloadOnceForChunkError()) return
    console.error("[app error boundary]", error)
  }, [error, branchClosed])

  if (branchClosed) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 sm:px-6 text-center">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold text-foreground">Bu şube kapatılmış</h1>
          <p className="max-w-sm text-sm text-muted-foreground">{BRANCH_CLOSED_WRITE_MESSAGE}</p>
        </div>
        <BrandSpinner size={40} label="Açık şubenize yönlendiriliyorsunuz" />
      </div>
    )
  }

  // The read-only message is preserved in dev; prod masks it to a generic string.
  const isReadOnly = error.message?.includes("Salt-okunur")

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 sm:px-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-warning/15">
        <AlertTriangle className="size-6 text-warning-strong" />
      </div>
      <div className="space-y-1">
        <h1 className="text-lg font-semibold text-foreground">
          {isReadOnly ? "Salt-okunur mod" : "Bir şeyler ters gitti"}
        </h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          {isReadOnly
            ? "Taklit (impersonation) oturumu salt-okunurdur — bu ekranda değişiklik yapılamaz."
            : "İşlem tamamlanamadı. Lütfen tekrar deneyin."}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={reset}
        >
          <RotateCw className="size-4" /> Tekrar dene
        </Button>
        <Button asChild variant="foreground">
          <Link href="/dashboard">Panele dön</Link>
        </Button>
      </div>
    </div>
  )
}
