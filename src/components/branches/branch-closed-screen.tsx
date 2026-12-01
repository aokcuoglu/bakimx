"use client"

import { useEffect, useRef, useState } from "react"
import { Building2 } from "lucide-react"
import { logoutAction } from "@/app/(site)/(auth)/login/actions"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { Button } from "@/components/ui/button"
import {
  BRANCH_CLOSED_NOTICE_PARAM,
  BRANCH_CLOSED_NOTICE_VALUE,
} from "@/lib/branches/branch-open"
import { requestBranchSwitch } from "@/lib/branch-switch-request"

export type BranchClosedTarget = {
  workshopId: string
  name: string
  city: string
  /** Hedef şubedeki rolün ana sayfası. */
  home: string
}

type Mode = "auto" | "pick" | "readonly"

function targetHref(target: BranchClosedTarget): string {
  return `${target.home}?${BRANCH_CLOSED_NOTICE_PARAM}=${BRANCH_CLOSED_NOTICE_VALUE}`
}

/**
 * Oturumun şubesi kapatıldığında sayfa yerine gösterilir (#1210). `auto`: tek açık
 * üyelik varsa kendiliğinden geçer; `pick`: birden çok açık şube arasından seçtirir;
 * `readonly`: taklit (impersonation) oturumu — geçiş yok, yalnız bilgi.
 */
export function BranchClosedScreen({
  mode,
  targets = [],
}: {
  mode: Mode
  targets?: BranchClosedTarget[]
}) {
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const started = useRef(false)
  const autoTarget = mode === "auto" ? targets[0] : undefined

  async function switchTo(target: BranchClosedTarget) {
    setBusyId(target.workshopId)
    const result = await requestBranchSwitch(target.workshopId)
    if (!result.ok) {
      setBusyId(null)
      setFailed(true)
      return
    }
    window.location.assign(targetHref(target))
  }

  useEffect(() => {
    if (!autoTarget || started.current) return
    started.current = true
    void switchTo(autoTarget)
  }, [autoTarget])

  const switching = Boolean(autoTarget) && !failed
  const listed = mode === "pick" || failed ? targets : []

  return (
    <div className="min-h-screen bg-muted px-4 py-10">
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-primary/10">
          <Building2 className="size-7 text-primary-strong" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">Bu şube kapatılmış</h1>
          {mode === "readonly" && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Taklit edilen kullanıcının şubesi kapatılmış; veri görüntülenemez.
            </p>
          )}
          {switching && autoTarget && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              {autoTarget.name} şubesine geçiliyor…
            </p>
          )}
          {listed.length > 0 && (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Devam etmek için bir şube seçin.
            </p>
          )}
        </div>
        {switching && <BrandSpinner size={40} label="Şube değiştiriliyor" />}
        {listed.length > 0 && (
          <ul className="flex w-full flex-col gap-2">
            {listed.map((target) => (
              <li key={target.workshopId}>
                <Button
                  type="button"
                  variant="outline"
                  size="row"
                  className="w-full"
                  disabled={busyId !== null}
                  onClick={() => void switchTo(target)}
                >
                  <span className="flex flex-col items-start text-left">
                    <span className="font-medium text-foreground">{target.name}</span>
                    <span className="text-xs text-muted-foreground">{target.city}</span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {failed && (
          <p role="alert" className="text-sm text-destructive-strong">
            Şube değiştirilemedi. Listeden tekrar deneyin.
          </p>
        )}
        {mode !== "readonly" && (
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">
              Çıkış yap
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
