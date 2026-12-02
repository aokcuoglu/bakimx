"use client"

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react"
import { AlertTriangle, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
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
import { getCustomerMergePreviewAction, mergeCustomersAction } from "@/app/(app)/customers/actions"
import { useStalledRecovery } from "@/hooks/use-stalled-recovery"
import { BRANCH_CLOSED_REDIRECT_MESSAGE } from "@/lib/branches/branch-open"
import { recoverFromBranchClosed } from "@/lib/branches/branch-closed-fetch"
import { isBranchClosedDigestError, mergePreviewFailureState } from "@/lib/customers/merge-preview-state"
import { formatPhoneTR } from "@/lib/format"
import {
  MERGE_FIELD_LABELS,
  type CustomerMergeCounts,
  type CustomerMergePreview,
} from "@/lib/customers/merge"

/**
 * Müşteri birleştirmenin iki giriş noktası (müşteri detayı ⋯ menüsü ve
 * Olası Mükerrerler sayfası) aynı önizlemeyi ve aynı onay adımını kullanır (#1237).
 */

export const MERGE_FAILED_MESSAGE = "Birleştirme tamamlanamadı. Tekrar deneyin."

const COUNT_LABELS: Array<[keyof CustomerMergeCounts, string]> = [
  ["vehicles", "Araç"],
  ["intakes", "Araç kabul"],
  ["quotes", "Teklif"],
  ["appointments", "Randevu"],
  ["reminders", "Hatırlatma"],
  ["collections", "Tahsilat"],
]

type PreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; preview: CustomerMergePreview }
  | { status: "error"; error: string; retry: () => void }
  | { status: "redirecting"; stalled: boolean }

type FetchedState =
  | { status: "ready"; preview: CustomerMergePreview }
  | { status: "error"; error: string }
  | { status: "redirecting" }

/**
 * Ana kayıt + kopyalar değiştikçe sunucudan salt okunur önizlemeyi çeker.
 * Hata durumunda `retry` aynı seçimi yeniden ister.
 */
export function useCustomerMergePreview(survivorId: string | null, duplicateIds: readonly string[]): PreviewState {
  const key = survivorId && duplicateIds.length > 0 ? `${survivorId}|${duplicateIds.join(",")}` : ""
  const [attempt, setAttempt] = useState(0)
  const requestKey = key ? `${key}#${attempt}` : ""
  const [result, setResult] = useState<{ requestKey: string; state: FetchedState } | null>(null)

  useEffect(() => {
    if (!requestKey) return
    let active = true
    const [survivor, rest] = requestKey.split("#")[0].split("|")
    getCustomerMergePreviewAction(survivor, rest.split(","))
      .then((res) => {
        if (!active) return
        setResult({
          requestKey,
          state: res.success ? { status: "ready", preview: res.preview } : { status: "error", error: res.error },
        })
      })
      .catch((err: unknown) => {
        if (!active) return
        // Bayat kapalı-şube oturumu (#1228): kurtarmayı `useStalledRecovery` başlatır (#1309).
        setResult({ requestKey, state: mergePreviewFailureState(err) })
      })
    return () => {
      active = false
    }
  }, [requestKey])

  const redirecting = result?.requestKey === requestKey && result.state.status === "redirecting"
  const stalled = useStalledRecovery(recoverFromBranchClosed, redirecting)

  if (!requestKey) return { status: "idle" }
  if (!result || result.requestKey !== requestKey) return { status: "loading" }
  if (result.state.status === "redirecting") return { status: "redirecting", stalled }
  if (result.state.status === "error") {
    return { ...result.state, retry: () => setAttempt((n) => n + 1) }
  }
  return result.state
}

/**
 * Kapalı-şube tam sayfa kurtarması sürerken (önizleme ve onay, #1309/#1345):
 * önce "yönlendiriliyor", gezinme iptal edilirse elle çıkış bağlantısı.
 */
function BranchClosedRedirectStatus({ stalled }: { stalled: boolean }) {
  const linkRef = useRef<HTMLAnchorElement>(null)

  // FullPageRecovery ile aynı: takılma başladığında odak tek çıkış yoluna taşınır.
  useEffect(() => {
    if (stalled) linkRef.current?.focus()
  }, [stalled])

  if (!stalled) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {BRANCH_CLOSED_REDIRECT_MESSAGE}
      </p>
    )
  }
  return (
    <Alert variant="warning">
      <AlertTriangle />
      <AlertDescription className="space-y-2">
        <div>Çalıştığınız şube kapatıldı.</div>
        <div>Yönlendirme tamamlanmadı. Devam etmek için düğmeyi kullanın.</div>
        {/* Varsayılan boyut dokunma hedefi için. */}
        <Button asChild variant="outline">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- tam sayfa yükleme şart: layout'un kapalı şube kurtarması yalnız böyle çalışır (#1304) */}
          <a ref={linkRef} href="/">Ana sayfaya git</a>
        </Button>
      </AlertDescription>
    </Alert>
  )
}

export function MergePreviewSummary({ state }: { state: PreviewState }) {
  if (state.status === "idle") return null
  if (state.status === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Önizleme hazırlanıyor…
      </p>
    )
  }
  if (state.status === "redirecting") return <BranchClosedRedirectStatus stalled={state.stalled} />
  if (state.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertDescription className="space-y-2">
          <div>{state.error}</div>
          <Button type="button" variant="outline" size="sm" onClick={state.retry}>
            Tekrar dene
          </Button>
        </AlertDescription>
      </Alert>
    )
  }

  const { preview } = state
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid gap-2">
        <div className="rounded-md bg-muted px-3 py-2 text-muted-foreground-strong">
          <dt className="text-xs">Kalacak kayıt</dt>
          <dd className="font-medium text-foreground">
            {preview.survivor.label}
            {preview.survivor.phone ? (
              <span className="ml-2 font-normal text-muted-foreground-strong">{formatPhoneTR(preview.survivor.phone)}</span>
            ) : null}
          </dd>
        </div>
        <div className="rounded-md bg-muted px-3 py-2 text-muted-foreground-strong">
          <dt className="text-xs">{preview.duplicates.length > 1 ? "Silinecek kayıtlar" : "Silinecek kayıt"}</dt>
          {preview.duplicates.map((d) => (
            <dd key={d.id} className="font-medium text-foreground">
              {d.label}
              {d.phone ? (
                <span className="ml-2 font-normal text-muted-foreground-strong">{formatPhoneTR(d.phone)}</span>
              ) : null}
            </dd>
          ))}
        </div>
      </dl>

      <div>
        <p className="mb-1.5 text-xs text-muted-foreground">Ana kayda taşınacaklar</p>
        <dl className="grid grid-cols-3 gap-2">
          {COUNT_LABELS.map(([key, label]) => (
            <div key={key} className="rounded-md border border-border px-2 py-1.5 text-center">
              <dd className="text-base font-semibold tabular-nums">{preview.totals[key]}</dd>
              <dt className="text-xs text-muted-foreground">{label}</dt>
            </div>
          ))}
        </dl>
      </div>

      {preview.backfilled.length > 0 ? (
        <p className="text-muted-foreground">
          Ana kayıtta boş olan şu bilgiler doldurulur:{" "}
          <span className="text-foreground">{preview.backfilled.map((f) => MERGE_FIELD_LABELS[f]).join(", ")}</span>
        </p>
      ) : null}

      {preview.conflicts.length > 0 ? (
        <Alert variant="warning">
          <AlertTriangle />
          <AlertDescription>
            Şu alanlar iki kayıtta farklı; ana kayıttaki değer korunur:{" "}
            {preview.conflicts.map((f) => MERGE_FIELD_LABELS[f]).join(", ")}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

/**
 * Son onay. Birleştirme geri alınamaz; onay düğmesi işlem bitene kadar
 * diyaloğu açık tutar (AlertDialogAction varsayılan olarak tıklamada kapatır).
 */
export function MergeConfirmDialog({
  open,
  onOpenChange,
  survivorId,
  survivorLabel,
  duplicateIds,
  duplicateLabels,
  onMerged,
  confirmDisabled = false,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  survivorId: string
  survivorLabel: string
  duplicateIds: readonly string[]
  duplicateLabels: readonly string[]
  onMerged: () => void
  /** Önizleme hazır değilken onay kapalı kalır. */
  confirmDisabled?: boolean
  /** Onay metninin altında gösterilecek ek içerik (ör. önizleme). */
  children?: ReactNode
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // `mergeCustomersAction` kapalı-şube reddini (`BranchClosedError`) fırlatır; genel
  // hata yerine tam sayfa kurtarma başlar (#1345).
  const [redirecting, setRedirecting] = useState(false)
  const stalled = useStalledRecovery(recoverFromBranchClosed, redirecting)

  function confirm() {
    setError(null)
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof mergeCustomersAction>>
      try {
        result = await mergeCustomersAction(survivorId, [...duplicateIds])
      } catch (err) {
        if (isBranchClosedDigestError(err)) setRedirecting(true)
        else setError(MERGE_FAILED_MESSAGE)
        return
      }
      if (!result.success) {
        setError(result.error)
        return
      }
      toast.success("Müşteriler birleştirildi")
      onOpenChange(false)
      onMerged()
    })
  }

  const deleted = duplicateLabels.map((l) => `“${l}”`).join(", ")
  const several = duplicateLabels.length > 1

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        if (!next) {
          setError(null)
          setRedirecting(false)
        }
        onOpenChange(next)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Müşteriler birleştirilsin mi?</AlertDialogTitle>
          <AlertDialogDescription>
            {deleted} {several ? "silinecek; bunlara" : "silinecek;"} bağlı tüm kayıtlar “{survivorLabel}” altına
            taşınacak. Bu işlem geri alınamaz.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {redirecting ? <BranchClosedRedirectStatus stalled={stalled} /> : null}
        {error ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Vazgeç</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending || confirmDisabled || redirecting}
            onClick={(e) => {
              e.preventDefault()
              confirm()
            }}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            Birleştir
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
