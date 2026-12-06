"use client"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { GENERIC_ACTION_ERROR, isNextRedirectError } from "@/lib/action-client-error"
import { removeWorkshopUserEmail } from "@/app/admin/actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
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

/**
 * Yönetim konsolundan üyenin e-postasını kaldırma onayı (#1459). Çağrı yeri her
 * açılışta değişen bir `key` verir; hata temiz başlar.
 */
export function RemoveWorkshopUserEmailDialog({
  open,
  workshopId,
  user,
  onClose,
}: {
  open: boolean
  workshopId: string
  user: { id: string; label: string; email: string }
  onClose: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")

  function remove() {
    setError("")
    startTransition(async () => {
      try {
        const res = await removeWorkshopUserEmail(workshopId, user.id)
        if (!res.ok) {
          setError(res.error || GENERIC_ACTION_ERROR)
          return
        }
        toast.success("E-posta kaldırıldı")
        onClose()
      } catch (err) {
        if (isNextRedirectError(err)) return
        setError(GENERIC_ACTION_ERROR)
      }
    })
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !isPending) onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>E-postayı kaldır</AlertDialogTitle>
          <AlertDialogDescription>
            {user.label} hesabından{" "}
            <strong className="break-all font-medium text-foreground">{user.email}</strong> adresi kaldırılacak.
            Kullanıcı bundan sonra yalnız kullanıcı adıyla giriş yapar. Bekleyen şifre sıfırlama bağlantıları
            geçersiz olur. Kaldırılan adrese ve iş yeri sahiplerine bilgi e-postası gider.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Vazgeç</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={isPending}
            onClick={(event) => {
              event.preventDefault()
              remove()
            }}
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Kaldırılıyor…
              </>
            ) : (
              "E-postayı kaldır"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
