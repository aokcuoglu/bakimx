"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { AddonResumeDialog } from "@/components/billing/addon-cancel-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { addonPurchaseHref, addonSectionHref } from "@/lib/billing/addon-purchase"
import { exhaustedNote, exhaustedPanelActions, type SlotPreflight } from "@/lib/billing/branch-slot-preflight"

/**
 * Şube sihirbazının "hak doldu" paneli. Bekleyen ve geri alınabilir ek şube
 * iptali burada onayla yerinde geri alınır (#1180); ardından ön kontrol yeniden
 * okunur ve hak açıldıysa sihirbaz forma döner. Panel yenileme sırasında
 * takılı kalır ki reddedilen geri almanın durumu (`resumeFailed`) kaybolmasın.
 */
export function BranchSlotsExhaustedPanel({
  slots,
  refreshing,
  onClose,
  onRefresh,
}: {
  slots: SlotPreflight
  refreshing: boolean
  onClose: () => void
  onRefresh: () => void
}) {
  const router = useRouter()
  const [resumeOpen, setResumeOpen] = useState(false)
  const [resumeFailed, setResumeFailed] = useState(false)
  const [resumeError, setResumeError] = useState<string | null>(null)
  const actions = exhaustedPanelActions(slots, resumeFailed)

  return (
    <div className="space-y-4 py-5">
      <Alert variant="warning">
        <AlertTriangle />
        <AlertDescription>{exhaustedNote(slots)}</AlertDescription>
      </Alert>
      {resumeError && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertDescription>{resumeError}</AlertDescription>
        </Alert>
      )}
      <DialogFooter className="gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" onClick={onClose}>
          {actions.dismissLabel}
        </Button>
        {actions.primary === "purchase" && (
          <Button asChild variant="foreground">
            <Link href={addonPurchaseHref("multiBranch")} onClick={onClose}>
              Ek şube hakkı satın al
            </Link>
          </Button>
        )}
        {actions.primary === "resume" && (
          <Button type="button" variant="foreground" disabled={refreshing} onClick={() => setResumeOpen(true)}>
            İptali geri al
          </Button>
        )}
        {actions.primary === "packages" && (
          <Button asChild variant="foreground">
            <Link
              href={addonSectionHref()}
              aria-disabled={refreshing || undefined}
              onClick={(event) => {
                if (refreshing) {
                  event.preventDefault()
                  return
                }
                onClose()
              }}
            >
              Paketler’e git
            </Link>
          </Button>
        )}
      </DialogFooter>
      {slots.pendingCancel && (
        <AddonResumeDialog
          addonKey="multiBranch"
          quantity={slots.pendingCancel.quantity}
          effectiveAt={slots.pendingCancel.effectiveAt}
          open={resumeOpen}
          onOpenChange={setResumeOpen}
          onResumed={() => {
            setResumeError(null)
            router.refresh()
            onRefresh()
          }}
          onFailed={(message) => {
            setResumeError(message)
            setResumeFailed(true)
            onRefresh()
          }}
        />
      )}
    </div>
  )
}
