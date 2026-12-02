"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { Button } from "@/components/ui/button"
import { useStalledRecovery } from "@/hooks/use-stalled-recovery"

type ExitProps = { exitHref: string; onExit?: never } | { onExit: () => void; exitHref?: never }

/**
 * Tam sayfa kurtarma gerektiren hata sınırlarının ortak ekranı (#1304, #1309).
 * `recover` modül düzeyinde kararlı bir işlev olmalıdır. Gezinme iptal edilirse
 * dönen gösterge yerine elle çıkış düğmesi çıkar ve odak ona taşınır.
 * `exitHref` düz `<a>`dır: `next/link` yumuşak gezinmesi layout kurtarmasını çalıştırmaz.
 * `secondaryAction` yalnız takılınca, çıkış kontrolünün yanında çizilir (#1345).
 */
export function FullPageRecovery({
  title,
  message,
  recover,
  exitLabel,
  stalledMessage = "Yönlendirme tamamlanmadı. Devam etmek için düğmeyi kullanın.",
  secondaryAction,
  exitHref,
  onExit,
}: {
  title: string
  message: string
  recover: () => boolean
  exitLabel: string
  stalledMessage?: string
  /** Takılınca çıkış kontrolünün yanında gösterilen ek eylem (ör. taklitten çık). */
  secondaryAction?: ReactNode
} & ExitProps) {
  const stalled = useStalledRecovery(recover)
  const linkRef = useRef<HTMLAnchorElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!stalled) return
    ;(linkRef.current ?? buttonRef.current)?.focus()
  }, [stalled])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 sm:px-6 text-center">
      <div role="status" aria-live="polite" className="space-y-1">
        <h1 className="text-lg font-semibold text-foreground">{title}</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{message}</p>
        {stalled ? (
          <p className="max-w-sm text-sm text-muted-foreground">
            {stalledMessage}
          </p>
        ) : null}
      </div>
      {stalled ? (
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row [&>*]:w-full sm:[&>*]:w-auto">
          {exitHref !== undefined ? (
            <Button asChild variant="navy">
              <a ref={linkRef} href={exitHref}>{exitLabel}</a>
            </Button>
          ) : (
            <Button ref={buttonRef} type="button" variant="navy" onClick={onExit}>
              {exitLabel}
            </Button>
          )}
          {secondaryAction}
        </div>
      ) : (
        <div aria-hidden="true">
          <BrandSpinner size={40} />
        </div>
      )}
    </div>
  )
}
