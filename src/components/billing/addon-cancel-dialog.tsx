"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { cancelAddonAtPeriodEnd, resumeAddon } from "@/app/(app)/billing/addon-actions"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  addonName,
  isSelfCancellableAddonKey,
  type AddonCancelState,
  type SelfCancellableAddonKey,
} from "@/lib/billing/addon-cancellation"
import { formatTrLongDate } from "@/lib/format-date"

/** Dönem sonu iptali bekleyen satırın açıklaması (#1052). */
export function addonCancelCaption(state: AddonCancelState | undefined, key: string): string[] | undefined {
  const pending = state?.pending.find((p) => p.key === key)
  if (!pending) return undefined
  return [`${formatTrLongDate(pending.effectiveAt)} tarihinde kapanacak; yenilemede ücretlendirilmez.`]
}

/** Satırda iptal eylemi çizilecek mi: iptali bekliyor ya da (yetki varken) iptal edilebilir. */
export function hasAddonCancelAction(state: AddonCancelState | undefined, key: string, canCancel: boolean): boolean {
  if (!state) return false
  if (state.pending.some((p) => p.key === key)) return true
  return canCancel && isSelfCancellableAddonKey(key) && state.cancellable.includes(key)
}

/**
 * Ek özellik satırının iptal eylemi (#1052): ücretli ve açık dönemdeyse
 * "Dönem sonunda iptal et", iptali bekliyorsa "İptal edilecek" + (uygunsa)
 * "İptali geri al". Çizilip çizilmeyeceğine `hasAddonCancelAction` karar verir.
 */
export function AddonCancelRowAction({
  addonKey,
  state,
  canManage,
  onCancel,
}: {
  addonKey: string
  state: AddonCancelState | undefined
  canManage: boolean
  onCancel?: (key: SelfCancellableAddonKey) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const pending = state?.pending.find((p) => p.key === addonKey)
  const name = addonName(addonKey)

  async function resume() {
    setBusy(true)
    try {
      const result = await resumeAddon({ key: addonKey })
      if (result.ok) {
        toast.success(`İptal geri alındı. ${name} yenilemeye dahil.`)
        router.refresh()
      } else toast.error(result.error)
    } catch {
      toast.error("İptal geri alınamadı. Lütfen tekrar deneyin.")
    } finally {
      setBusy(false)
    }
  }

  if (pending) {
    return (
      <div className="flex flex-col items-end gap-1.5">
        <Badge variant="outline">İptal edilecek</Badge>
        {canManage && pending.resumable && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void resume()}>
            İptali geri al
            <span className="sr-only"> {name}</span>
          </Button>
        )}
      </div>
    )
  }
  if (!onCancel || !hasAddonCancelAction(state, addonKey, canManage) || !isSelfCancellableAddonKey(addonKey)) return null
  return (
    <Button type="button" variant="outline" onClick={() => onCancel(addonKey)}>
      Dönem sonunda iptal et
      <span className="sr-only"> {name}</span>
    </Button>
  )
}

/** "Dönem sonunda iptal et" onayı (#1052). İade yapılmadığını açıkça söyler. */
export function AddonCancelDialog({
  addonKey,
  effectiveAt,
  open,
  onOpenChange,
}: {
  addonKey: SelfCancellableAddonKey
  effectiveAt: Date | string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const name = addonName(addonKey)
  const date = formatTrLongDate(effectiveAt)

  async function confirm() {
    setBusy(true)
    try {
      const result = await cancelAddonAtPeriodEnd({ key: addonKey })
      if (result.ok) {
        toast.success(`${name} dönem sonunda iptal edilecek.`)
        onOpenChange(false)
        router.refresh()
      } else toast.error(result.error)
    } catch {
      toast.error("İptal kaydedilemedi. Lütfen tekrar deneyin.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{name} dönem sonunda iptal edilsin mi?</AlertDialogTitle>
          <AlertDialogDescription>
            {name}, {date} tarihine kadar açık kalır. Sonraki yenilemede ücretlendirilmez ve o tarihte kapanır. İade yapılmaz.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Vazgeç</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); void confirm() }}>
            Dönem sonunda iptal et
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
