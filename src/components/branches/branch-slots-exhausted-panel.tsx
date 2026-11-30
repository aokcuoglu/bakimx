"use client"

import { useRef, useState, type Ref } from "react"
import Link from "next/link"
import { AlertTriangle } from "lucide-react"
import { AddonResumeDialog } from "@/components/billing/addon-cancel-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { PENDING_PAYMENT_NOTICE_ID, addonPurchaseHref, addonSectionHref } from "@/lib/billing/addon-purchase"
import { exhaustedNote, exhaustedPanelActions, type SlotPreflight } from "@/lib/billing/branch-slot-preflight"

/**
 * Şube sihirbazının "hak doldu" paneli. Bekleyen ve geri alınabilir ek şube
 * iptali burada onayla yerinde geri alınır (#1180); ardından sihirbaz ön kontrolü
 * yeniden okur ve hak açıldıysa forma döner. Reddedilen geri almanın iletisi
 * (`resumeError`) sihirbazda tutulur ki panel sökülse de kaybolmasın.
 */
export function BranchSlotsExhaustedPanel({
  slots,
  refreshing,
  resumeError,
  panelRef,
  onClose,
  onResumed,
  onResumeFailed,
}: {
  slots: SlotPreflight
  refreshing: boolean
  resumeError: string | null
  /** Yenileme sonrası odağın taşınacağı kap (sihirbaz yönetir). */
  panelRef?: Ref<HTMLDivElement>
  onClose: () => void
  onResumed: () => void
  onResumeFailed: (error: string) => void
}) {
  const [resumeOpen, setResumeOpen] = useState(false)
  const errorRef = useRef<HTMLDivElement>(null)
  // Onay bir sonuçla kapandıysa odak tetikleyiciye dönmez: başarıda sihirbaz,
  // ret durumunda kalıcı hata uyarısı odağı alır.
  const outcome = useRef<"resumed" | "failed" | null>(null)
  const actions = exhaustedPanelActions(slots, resumeError !== null)

  return (
    <div ref={panelRef} tabIndex={-1} aria-busy={refreshing} className="space-y-4 py-5 outline-none">
      <Alert variant="warning">
        <AlertTriangle />
        <AlertDescription>{exhaustedNote(slots, resumeError)}</AlertDescription>
      </Alert>
      {resumeError && (
        <Alert ref={errorRef} tabIndex={-1} variant="destructive" className="outline-none">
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
        {actions.primary === "pendingPayment" && (
          <Button asChild variant="foreground">
            <Link href={`/settings/plans#${PENDING_PAYMENT_NOTICE_ID}`} onClick={onClose}>
              Bekleyen ödemeye git
            </Link>
          </Button>
        )}
        {actions.primary === "packages" &&
          (refreshing ? (
            <Button type="button" variant="foreground" disabled>
              Paketler’e git
            </Button>
          ) : (
            <Button asChild variant="foreground">
              <Link href={addonSectionHref()} onClick={onClose}>
                Paketler’e git
              </Link>
            </Button>
          ))}
      </DialogFooter>
      {slots.pendingCancel && (
        <AddonResumeDialog
          addonKey="multiBranch"
          quantity={slots.pendingCancel.quantity}
          effectiveAt={slots.pendingCancel.effectiveAt}
          open={resumeOpen}
          onOpenChange={setResumeOpen}
          failureToast={false}
          onCloseAutoFocus={(event) => {
            const result = outcome.current
            outcome.current = null
            if (!result) return
            event.preventDefault()
            if (result === "failed") errorRef.current?.focus()
          }}
          onResumed={() => {
            outcome.current = "resumed"
            onResumed()
          }}
          onFailed={(message) => {
            outcome.current = "failed"
            onResumeFailed(message)
          }}
        />
      )}
    </div>
  )
}
