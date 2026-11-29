"use client"

import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useBranchSwitch } from "@/hooks/use-branch-switch"
import { ACCOUNT_SWITCH_LANDING } from "@/lib/billing/account-switch"

export function SwitchToAccountButton({ workshopId }: { workshopId: string }) {
  const { busy, switchTo } = useBranchSwitch()
  return (
    <Button
      type="button"
      variant="outline"
      size="default"
      className="w-full shrink-0 sm:w-auto"
      disabled={busy}
      onClick={() => switchTo(workshopId, { redirectTo: ACCOUNT_SWITCH_LANDING })}
    >
      {busy && <Loader2 className="animate-spin" />}
      Ana şubeye geç
    </Button>
  )
}
