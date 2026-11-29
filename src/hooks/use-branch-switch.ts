"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { requestBranchSwitch } from "@/lib/branch-switch-request"

/** Şube değiştirme: istek, hata toast'ı ve tam sayfa yönlendirme tek yerde. */
export function useBranchSwitch() {
  const [pending, startTransition] = useTransition()
  const [redirecting, setRedirecting] = useState(false)
  const busy = pending || redirecting

  function switchTo(workshopId: string, opts: { redirectTo: string; onSuccess?: () => void }) {
    if (busy) return
    startTransition(async () => {
      const result = await requestBranchSwitch(workshopId)
      if (!result.ok) {
        toast.error(result.message)
        return
      }
      setRedirecting(true)
      opts.onSuccess?.()
      window.location.assign(opts.redirectTo)
    })
  }

  return { busy, switchTo }
}
