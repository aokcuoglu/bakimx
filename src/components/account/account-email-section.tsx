"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, isNextRedirectError } from "@/lib/action-client-error"
import { cancelOwnEmailVerificationAction, resendOwnEmailVerificationAction } from "@/app/(app)/account/actions"
import { AddOwnEmailDialog } from "@/components/account/add-own-email-dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type AccountPendingEmail = { email: string; expired: boolean }

/**
 * E-postasız (kullanıcı adıyla açılmış) hesabın e-posta bölümü (#1449).
 *
 * Bekleyen doğrulama yoksa "E-posta ekle"; varsa adres ve durumu, yeniden
 * gönderme ve iptal. `canAddEmail` kapalıyken (destek oturumu) yalnız durum
 * görünür — sunucu action'ları aynı oturumu zaten reddeder.
 */
export function AccountEmailSection({
  pendingEmail,
  canAddEmail,
}: {
  pendingEmail: AccountPendingEmail | null
  canAddEmail: boolean
}) {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [dialogKey, setDialogKey] = useState(0)
  const [isPending, startTransition] = useTransition()

  function openDialog() {
    setDialogKey((k) => k + 1)
    setDialogOpen(true)
  }

  function resend() {
    startTransition(async () => {
      try {
        const res = await resendOwnEmailVerificationAction()
        if (!res.ok) {
          toast.error(res.error || GENERIC_ACTION_ERROR)
          return
        }
        if (res.emailDelivered === false) {
          toast.warning("Doğrulama kaydedildi ancak e-posta gönderilemedi. Yeniden gönderin.")
        } else {
          toast.success("Doğrulama e-postası gönderildi")
        }
      } catch (err) {
        if (isNextRedirectError(err)) return
        toast.error(GENERIC_ACTION_ERROR)
      }
    })
  }

  function cancel() {
    startTransition(async () => {
      try {
        const res = await cancelOwnEmailVerificationAction()
        if (!res.ok) {
          toast.error(res.error || GENERIC_ACTION_ERROR)
          return
        }
        toast.success("Doğrulama iptal edildi")
      } catch (err) {
        if (isNextRedirectError(err)) return
        toast.error(GENERIC_ACTION_ERROR)
      }
    })
  }

  return (
    <div>
      <h2 className="mb-1 text-xs font-medium text-muted-foreground">E-posta adresi</h2>
      {pendingEmail ? (
        <div className="space-y-2">
          <p
            className={cn(
              "break-all text-sm",
              pendingEmail.expired ? "text-warning-strong" : "text-muted-foreground",
            )}
          >
            {pendingEmail.expired ? "Doğrulama süresi doldu" : "Doğrulama bekleniyor"} · {pendingEmail.email}
          </p>
          {canAddEmail ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={resend} disabled={isPending}>
                Yeniden gönder
              </Button>
              <Button type="button" variant="destructive-outline" onClick={cancel} disabled={isPending}>
                İptal et
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Şifrenizi unutursanız yenileme bağlantısı bu adrese gider. Kullanıcı adınızla girişiniz değişmez.
          </p>
          {canAddEmail ? (
            <Button type="button" variant="outline" onClick={openDialog}>
              E-posta ekle
            </Button>
          ) : null}
        </div>
      )}
      {canAddEmail ? (
        <AddOwnEmailDialog
          key={dialogKey}
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          onAdded={() => setDialogOpen(false)}
        />
      ) : null}
    </div>
  )
}
