"use client"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, isNextRedirectError } from "@/lib/action-client-error"
import { cancelOwnEmailVerificationAction, resendOwnEmailVerificationAction } from "@/app/(app)/account/actions"
import { AddOwnEmailDialog } from "@/components/account/add-own-email-dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export type AccountPendingEmail = { email: string; expired: boolean }

/**
 * E-postasız (kullanıcı adıyla açılmış) hesabın e-posta bölümü (#1449).
 *
 * Bekleyen doğrulama yoksa "E-posta ekle"; varsa adres ve durumu, yeniden
 * gönderme ve iptal. `canAddEmail` kapalıyken (destek oturumu) yalnız durum
 * görünür — sunucu action'ları aynı oturumu zaten reddeder. İptal onay ister:
 * yeniden eklemek şifreyi tekrar sordurur.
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
  /** Hangi düğmenin çalıştığı: basılan düğme durumunu gösterir. */
  const [busy, setBusy] = useState<"resend" | "cancel" | null>(null)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)

  function openDialog() {
    setDialogKey((k) => k + 1)
    setDialogOpen(true)
  }

  function resend() {
    setBusy("resend")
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
      } finally {
        setBusy(null)
      }
    })
  }

  function cancel() {
    setBusy("cancel")
    startTransition(async () => {
      try {
        const res = await cancelOwnEmailVerificationAction()
        // Onay penceresi sonuç ne olursa olsun kapanır; hata toast'ta görünür.
        setConfirmCancelOpen(false)
        if (!res.ok) {
          toast.error(res.error || GENERIC_ACTION_ERROR)
          return
        }
        toast.success("Doğrulama iptal edildi")
      } catch (err) {
        if (isNextRedirectError(err)) return
        setConfirmCancelOpen(false)
        toast.error(GENERIC_ACTION_ERROR)
      } finally {
        setBusy(null)
      }
    })
  }

  return (
    <div>
      <h2 className="mb-1 text-xs font-medium text-muted-foreground">E-posta adresi</h2>
      {pendingEmail ? (
        <div className="space-y-2">
          <p
            role="status"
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
                {busy === "resend" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {busy === "resend" ? "Gönderiliyor…" : "Yeniden gönder"}
              </Button>
              <Button
                type="button"
                variant="destructive-outline"
                onClick={() => setConfirmCancelOpen(true)}
                disabled={isPending}
              >
                {busy === "cancel" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {busy === "cancel" ? "İptal ediliyor…" : "İptal et"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : canAddEmail ? (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Şifrenizi unutursanız yenileme bağlantısı bu adrese gider. Kullanıcı adınızla girişiniz değişmez.
          </p>
          <Button type="button" variant="outline" onClick={openDialog}>
            E-posta ekle
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Destek oturumunda e-posta eklenemez.</p>
      )}
      {canAddEmail && pendingEmail ? (
        <AlertDialog
          open={confirmCancelOpen}
          onOpenChange={(next) => {
            // İstek sürerken pencere kapanmasın.
            if (!isPending) setConfirmCancelOpen(next)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Doğrulama iptal edilsin mi?</AlertDialogTitle>
              <AlertDialogDescription>
                Gönderilen bağlantı geçersiz olur; yeniden eklemek için şifreniz tekrar sorulur.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isPending}>Vazgeç</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={isPending}
                onClick={(event) => {
                  // Pencere sonuç gelene kadar açık kalır.
                  event.preventDefault()
                  cancel()
                }}
              >
                {busy === "cancel" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {busy === "cancel" ? "İptal ediliyor…" : "Doğrulamayı iptal et"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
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
