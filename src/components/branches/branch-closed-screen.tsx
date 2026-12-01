"use client"

import { useEffect, useRef, useState } from "react"
import { Building2, Loader2 } from "lucide-react"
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
  const [failure, setFailure] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const started = useRef(false)
  const autoTarget = mode === "auto" ? targets[0] : undefined

  async function switchTo(target: BranchClosedTarget) {
    setBusyId(target.workshopId)
    setFailure(null)
    const result = await requestBranchSwitch(target.workshopId)
    if (!result.ok) {
      setBusyId(null)
      setFailure(result.message)
      return
    }
    window.location.assign(targetHref(target))
  }

  useEffect(() => {
    if (!autoTarget || started.current) return
    started.current = true
    void switchTo(autoTarget)
  }, [autoTarget])

  const failed = failure !== null
  const switching = Boolean(autoTarget) && !failed
  const listed = mode === "pick" || failed ? targets : []

  let description: string
  if (mode === "readonly") {
    description =
      "Taklit ettiğiniz kullanıcının şubesi kapatıldı; veri görüntülenemez. Üstteki bantta bulunan Çık düğmesiyle taklidi bitirebilirsiniz."
  } else if (failed) {
    description = `${failure} Aşağıdaki şubeye dokunarak tekrar deneyin.`
  } else if (switching && autoTarget) {
    description = `${autoTarget.name} şubesine geçiliyor…`
  } else {
    description = "Devam etmek için bir şube seçin."
  }

  return (
    <div className="min-h-dvh bg-muted px-4 py-10">
      <div className="mx-auto flex max-w-md flex-col items-center gap-6 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-primary/10">
          <Building2 className="size-7 text-primary-strong" aria-hidden="true" />
        </div>
        <div role="status" aria-live="polite" className="space-y-2">
          <h1 className="text-lg font-semibold text-foreground">Çalıştığınız şube kapatıldı</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
        </div>
        {switching && <BrandSpinner size={40} label="" />}
        {listed.length > 0 && (
          <ul className="flex w-full flex-col gap-2">
            {listed.map((target) => {
              const active = busyId === target.workshopId
              return (
                <li key={target.workshopId}>
                  <Button
                    type="button"
                    variant="outline"
                    size="row"
                    className="w-full"
                    aria-busy={active || undefined}
                    aria-disabled={busyId !== null || undefined}
                    onClick={() => {
                      if (busyId === null) void switchTo(target)
                    }}
                  >
                    <span className="flex flex-col items-start text-left">
                      <span className="font-medium text-foreground">{target.name}</span>
                      <span className="text-xs text-muted-foreground">{active ? "Geçiliyor…" : target.city}</span>
                    </span>
                    {active && <Loader2 className="ml-auto animate-spin" aria-hidden="true" />}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        {mode !== "readonly" && (
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm">
              Çıkış yap
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
