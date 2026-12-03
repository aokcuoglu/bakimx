"use client"

import { useRef, useState, useTransition, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { cancelAddonAtPeriodEnd, resumeAddon } from "@/app/(app)/billing/addon-actions"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  addonName,
  addonResumeDescription,
  addonResumeTarget,
  isSelfCancellableAddonKey,
  type AddonCancelState,
  type AddonResumeTarget,
  type SelfCancellableAddonKey,
} from "@/lib/billing/addon-cancellation"
import type { AddonOrderKey } from "@/lib/billing/addon-pricing"
import { addonRowId } from "@/lib/billing/addon-purchase"
import { formatTrLongDate } from "@/lib/format-date"

/** Dönem sonu iptali bekleyen satırın açıklaması (#1052). */
export function addonCancelCaption(state: AddonCancelState | undefined, key: string): string[] | undefined {
  const pending = state?.pending.find((p) => p.key === key)
  if (!pending) return undefined
  return [`${formatTrLongDate(pending.effectiveAt)} tarihinde kapanacak; yenilemede ücretlendirilmez.`]
}

/** İptali bekleyen satırın başlık rozeti; satırda tek durum rozeti kalır (#1052). */
export function addonCancelBadge(
  state: AddonCancelState | undefined,
  key: string,
): { label: string; variant: "outline" } | undefined {
  const pending = key === "multiBranch" ? state?.branchSlots.pending != null : state?.pending.some((p) => p.key === key)
  return pending ? { label: "İptal edilecek", variant: "outline" } : undefined
}

/**
 * Satırda iptal eylemi çizilecek mi (yetki varken): iptali bekliyorsa yalnız
 * geri alınabildiğinde, değilse iptal edilebildiğinde.
 */
export function hasAddonCancelAction(state: AddonCancelState | undefined, key: string, canCancel: boolean): boolean {
  if (!state || !canCancel) return false
  // Ek şube hakkı: yalnız bekleyen iptal geri alınabilirken; iptal düğmesi adetli, ayrı yoldan (#1122).
  if (key === "multiBranch") return state.branchSlots.pending?.resumable === true
  const pending = state.pending.find((p) => p.key === key)
  if (pending) return pending.resumable
  return isSelfCancellableAddonKey(key) && state.cancellable.includes(key)
}

/**
 * Ek özellik satırının iptal eylemi (#1052): ücretli ve açık dönemdeyse
 * "İptal et", iptali bekliyorsa (uygunsa) "İptali geri al". Durum rozeti
 * başlıkta (`addonCancelBadge`); çizilip çizilmeyeceğine `hasAddonCancelAction`
 * karar verir.
 *
 * "İptali geri al" tek tıkla yazmaz (#1219): ücret etkisini söyleyen
 * `AddonResumeDialog` onayını açar. Hedef açılışta anlık görüntü olarak
 * tutulur; bekleyen iptal yenilemeyle düşse de diyalog kapanış animasyonu
 * boyunca takılı kalır.
 *
 * - Başarı: sayfa hemen yenilenir; yenileme bitene kadar tetikleyici devre
 *   dışıdır (ikinci dokunuş zaten yapılmış bir geri almayı yeniden açmasın).
 * - Ret (dönem uzadı, bekleyen ödeme …): diyalog açık kalır, sunucu iletisi
 *   içinde kalıcı uyarı olarak görünür, tost basılmaz. Satır, diyalog
 *   kapandıktan SONRA yenilenir: açıkken yenilemek satırı uygunsuz bırakır ve
 *   eylemi (diyalogla birlikte) söker, ileti okunmadan kaybolurdu.
 * - Odak: denenmiş bir geri almadan sonra tetikleyici yenilemeyle kalkabilir,
 *   odak satıra (`tabIndex=-1`) gider. Satır eylemi yenilemeyle sökülse de
 *   (ek şube) Radix `FocusScope` söküldüğünde `onCloseAutoFocus`u yine çağırır.
 *   Yalnız "Vazgeç"te Radix varsayılanı (tetikleyiciye) geçerlidir.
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
  const [refreshing, startRefresh] = useTransition()
  const [resumeTarget, setResumeTarget] = useState<AddonResumeTarget | null>(null)
  const [resumeOpen, setResumeOpen] = useState(false)
  const focusRowOnClose = useRef(false)
  const refreshOnClose = useRef(false)
  const pending = addonKey === "multiBranch" ? state?.branchSlots.pending : state?.pending.find((p) => p.key === addonKey)
  const name = addonName(addonKey)

  function openResume() {
    if (refreshing) return
    const target = addonResumeTarget(state, addonKey)
    if (!target) return
    setResumeTarget(target)
    setResumeOpen(true)
  }

  let trigger: ReactNode = null
  if (pending) {
    if (canManage && pending.resumable) {
      trigger = (
        <Button type="button" variant="outline" disabled={refreshing} onClick={openResume}>
          İptali geri al
          <span className="sr-only"> {name}</span>
        </Button>
      )
    }
  } else if (onCancel && hasAddonCancelAction(state, addonKey, canManage) && isSelfCancellableAddonKey(addonKey)) {
    trigger = (
      <Button type="button" variant="outline" onClick={() => onCancel(addonKey)}>
        İptal et
        <span className="sr-only"> {name}</span>
      </Button>
    )
  }

  return (
    <>
      {trigger}
      {resumeTarget && (
        <AddonResumeDialog
          addonKey={resumeTarget.key}
          quantity={resumeTarget.quantity}
          effectiveAt={resumeTarget.effectiveAt}
          open={resumeOpen}
          onOpenChange={setResumeOpen}
          failureToast={false}
          failureInline
          onResumed={() => {
            refreshOnClose.current = false
            focusRowOnClose.current = true
            startRefresh(() => router.refresh())
          }}
          onFailed={() => {
            refreshOnClose.current = true
            focusRowOnClose.current = true
          }}
          onCloseAutoFocus={(event) => {
            const refresh = refreshOnClose.current
            const focusRow = focusRowOnClose.current
            refreshOnClose.current = false
            focusRowOnClose.current = false
            if (!focusRow) return
            event.preventDefault()
            document.getElementById(addonRowId(resumeTarget.key))?.focus()
            if (refresh) startRefresh(() => router.refresh())
          }}
        />
      )}
    </>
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
            {name}, {date} tarihine kadar kullanılmaya devam eder; bu tarihte yenilenmez ve ücretlendirilmez. Ödenen döneme ait ücret iade edilmez.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Vazgeç</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(event) => { event.preventDefault(); void confirm() }}
          >
            {busy ? "Kaydediliyor…" : "Dönem sonunda iptal et"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * "İptali geri al" onayı (#1180, #1219). Geri almak hakkı yenilemeye ücretli
 * olarak geri koyar, bu yüzden tek tıkla yazılmaz. İki çağıranı var: şube
 * sihirbazı bekleyen ek şube iptalini buradan yerinde geri alır; Paketler
 * sayfasındaki satır eylemi (`AddonCancelRowAction`) VIN / OCR / ek şube
 * iptalini aynı onaydan geçirir.
 *
 * Yazım `resumeAddon` üzerinden (yetki, kilit, bekleyen ödeme kontrolü ve audit
 * orada). Hatayı kalıcı gösteren çağıran `failureToast={false}` ile ikinci
 * (geçici) bildirimi kapatır. `failureInline` verilirse ret diyaloğu kapatmaz;
 * sunucu iletisi diyaloğun içinde kalıcı uyarı olarak görünür (yeniden açılışta
 * ve yeni denemede silinir). Odak yönetimini üstlenen çağıran `onCloseAutoFocus`
 * verir.
 */
export function AddonResumeDialog({
  addonKey,
  quantity,
  effectiveAt,
  open,
  onOpenChange,
  onResumed,
  onFailed,
  failureToast = true,
  failureInline = false,
  onCloseAutoFocus,
}: {
  addonKey: AddonOrderKey
  quantity: number
  effectiveAt: Date | string
  open: boolean
  onOpenChange: (open: boolean) => void
  onResumed: () => void
  onFailed: (error: string) => void
  failureToast?: boolean
  failureInline?: boolean
  onCloseAutoFocus?: (event: Event) => void
}) {
  const [busy, setBusy] = useState(false)
  const [inlineError, setInlineError] = useState<string | null>(null)
  const [wasOpen, setWasOpen] = useState(open)
  const name = addonName(addonKey)

  // Yeniden açılışta önceki denemenin iletisi gösterilmez.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setInlineError(null)
  }

  function fail(message: string) {
    if (failureToast) toast.error(message)
    if (failureInline) setInlineError(message)
    else onOpenChange(false)
    onFailed(message)
  }

  async function confirm() {
    setBusy(true)
    setInlineError(null)
    try {
      const result = await resumeAddon({ key: addonKey })
      if (result.ok) {
        toast.success(`İptal geri alındı. ${name} yenilemeye dahil.`)
        onOpenChange(false)
        onResumed()
      } else fail(result.error)
    } catch {
      fail("İptal geri alınamadı. Lütfen tekrar deneyin.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {addonKey === "multiBranch" ? "Ek şube hakkı iptali geri alınsın mı?" : `${name} iptali geri alınsın mı?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {addonResumeDescription(addonKey, quantity, formatTrLongDate(effectiveAt))}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {inlineError && (
          <Alert variant="destructive">
            <AlertDescription>{inlineError}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Vazgeç</AlertDialogCancel>
          <AlertDialogAction
            variant="foreground"
            disabled={busy}
            onClick={(event) => { event.preventDefault(); void confirm() }}
          >
            {busy ? "Geri alınıyor…" : "İptali geri al"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
