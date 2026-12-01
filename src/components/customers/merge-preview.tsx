"use client"

import { useEffect, useState, useTransition, type ReactNode } from "react"
import { AlertTriangle, Loader2 } from "lucide-react"
import { toast } from "sonner"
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
import { getCustomerMergePreviewAction, mergeCustomersAction } from "@/app/(app)/customers/actions"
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
  | { status: "error"; error: string }

/** Ana kayıt + kopyalar değiştikçe sunucudan salt okunur önizlemeyi çeker. */
export function useCustomerMergePreview(survivorId: string | null, duplicateIds: readonly string[]): PreviewState {
  const key = survivorId && duplicateIds.length > 0 ? `${survivorId}|${duplicateIds.join(",")}` : ""
  const [result, setResult] = useState<{ key: string; state: PreviewState } | null>(null)

  useEffect(() => {
    if (!key) return
    let active = true
    const [survivor, rest] = key.split("|")
    getCustomerMergePreviewAction(survivor, rest.split(","))
      .then((res) => {
        if (!active) return
        setResult({
          key,
          state: res.success ? { status: "ready", preview: res.preview } : { status: "error", error: res.error },
        })
      })
      .catch(() => {
        if (active) setResult({ key, state: { status: "error", error: "Önizleme yüklenemedi. Tekrar deneyin." } })
      })
    return () => {
      active = false
    }
  }, [key])

  if (!key) return { status: "idle" }
  if (!result || result.key !== key) return { status: "loading" }
  return result.state
}

export function MergePreviewSummary({ state }: { state: PreviewState }) {
  if (state.status === "idle") return null
  if (state.status === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" /> Önizleme hazırlanıyor…
      </p>
    )
  }
  if (state.status === "error") {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertDescription>{state.error}</AlertDescription>
      </Alert>
    )
  }

  const { preview } = state
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid gap-2">
        <div className="rounded-md bg-muted px-3 py-2">
          <dt className="text-xs text-muted-foreground">Kalacak kayıt</dt>
          <dd className="font-medium">
            {preview.survivor.label}
            {preview.survivor.phone ? (
              <span className="ml-2 font-normal text-muted-foreground">{formatPhoneTR(preview.survivor.phone)}</span>
            ) : null}
          </dd>
        </div>
        <div className="rounded-md bg-muted px-3 py-2">
          <dt className="text-xs text-muted-foreground">
            {preview.duplicates.length > 1 ? "Silinecek kayıtlar" : "Silinecek kayıt"}
          </dt>
          {preview.duplicates.map((d) => (
            <dd key={d.id} className="font-medium">
              {d.label}
              {d.phone ? <span className="ml-2 font-normal text-muted-foreground">{formatPhoneTR(d.phone)}</span> : null}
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
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  survivorId: string
  survivorLabel: string
  duplicateIds: readonly string[]
  duplicateLabels: readonly string[]
  onMerged: () => void
  /** Onay metninin altında gösterilecek ek içerik (ör. önizleme). */
  children?: ReactNode
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function confirm() {
    setError(null)
    startTransition(async () => {
      const result = await mergeCustomersAction(survivorId, [...duplicateIds])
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

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        if (!next) setError(null)
        onOpenChange(next)
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Müşteriler birleştirilsin mi?</AlertDialogTitle>
          <AlertDialogDescription>
            {deleted} silinecek, tüm kayıtları “{survivorLabel}” altına taşınacak. Bu işlem geri alınamaz.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {children}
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
            disabled={pending}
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
