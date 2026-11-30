"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { AlertTriangle, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { clearWorkshopAddonCancellation } from "@/app/admin/actions"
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { AdminAddonCancellationRow, AdminAddonCancellationState } from "@/lib/billing/admin-addon-cancellations"
import { formatTrDate, formatTrDateTime } from "@/lib/format-date"

interface WorkshopAddonCancellationsProps {
  workshopId: string
  rows: AdminAddonCancellationRow[]
  /** İstekte bulunan kullanıcının görünen adı (`requestedByUserId` → etiket). */
  requesterLabels: Record<string, string>
  /** Sayfadaki atölye hesap atölyesi mi; değilse liste salt okunur. */
  isAccount: boolean
  accountId: string
  accountName: string | null
  /** `manageWorkshops` yetkisi; yoksa "Kaldır" gösterilmez. */
  canManage: boolean
}

const STATE_BADGES: Record<
  AdminAddonCancellationState,
  { label: string; variant: "warning-tint" | "secondary" }
> = {
  scheduled: { label: "Dönem sonunda kapanacak", variant: "warning-tint" },
  due: { label: "Vadesi geçti · uygulanmayı bekliyor", variant: "secondary" },
  moot: { label: "Geçersiz · temizlenebilir", variant: "secondary" },
}

const PERIOD_EXTENDED_WARNING = "Dönem yenilenmiş; kaldırırsanız bu özellik yeni dönemde ücretsiz açık kalır."

function quantityText(row: AdminAddonCancellationRow): string | null {
  if (row.key !== "multiBranch") return null
  return row.effectiveQuantity === row.requestedQuantity
    ? `${row.requestedQuantity} hak`
    : `İstenen ${row.requestedQuantity} hak · kapanacak ${row.effectiveQuantity}`
}

function dialogDescription(row: AdminAddonCancellationRow): string {
  if (row.state === "moot") {
    return `${row.name} için kapatılacak ücretli bir hak kalmadı. Kaldırmak yalnız listeyi temizler; özellikler ve haklar değişmez.`
  }
  const subject =
    row.key === "multiBranch" ? `${row.effectiveQuantity} ek şube hakkı` : row.name
  if (row.state === "due") {
    return `İptalin vadesi ${formatTrDate(row.effectiveAt)} tarihinde geçti ama henüz uygulanmadı. Kaldırırsanız ${subject} kapanmaz ve hesapta kalır.`
  }
  return `${subject} ${formatTrDate(row.effectiveAt)} tarihinde kapanmayacak; sonraki yenilemede tahsil edilir.`
}

/**
 * Admin atölye detayında hesabın bekleyen dönem sonu iptalleri (#1174). Hesabın
 * HER girdisi listelenir (anlamsız olanlar dahil). Kaldırma yalnız hesap
 * atölyesinde ve `manageWorkshops` ile; sunucu (`clearWorkshopAddonCancellation`)
 * kilit, bekleyen ödeme ve yetki kurallarını kendisi uygular.
 */
export function WorkshopAddonCancellations({
  workshopId,
  rows,
  requesterLabels,
  isAccount,
  accountId,
  accountName,
  canManage,
}: WorkshopAddonCancellationsProps) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState("")
  const [openKey, setOpenKey] = useState<string | null>(null)
  const removable = isAccount && canManage

  function remove(row: AdminAddonCancellationRow) {
    setError("")
    startTransition(async () => {
      const result = await clearWorkshopAddonCancellation(workshopId, row.key)
      if (!result.ok) {
        setError(result.error)
        toast.error(result.error)
        return
      }
      setOpenKey(null)
      toast.success(`${row.name} için bekleyen iptal kaldırıldı`)
    })
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-md border">
        {rows.map((row) => {
          const badge = STATE_BADGES[row.state]
          const quantity = quantityText(row)
          const requester = row.requestedByUserId
            ? (requesterLabels[row.requestedByUserId] ?? "Bilinmeyen kullanıcı")
            : "Sistem"
          const warnExtended = row.periodExtended && row.state !== "moot"
          return (
            <li key={row.key} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{row.name}</span>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </div>
                {quantity && <p className="text-xs text-muted-foreground">{quantity}</p>}
                <p className="text-xs text-muted-foreground">Kapanış: {formatTrDate(row.effectiveAt)}</p>
                <p className="break-words text-xs text-muted-foreground">
                  İstek: {formatTrDateTime(row.requestedAt)} · {requester}
                </p>
                {warnExtended && (
                  <p className="text-xs text-warning-strong">Dönem bu istekten sonra yenilenmiş.</p>
                )}
              </div>
              {removable && (
                <AlertDialog
                  open={openKey === row.key}
                  onOpenChange={(open) => {
                    if (isPending) return
                    setError("")
                    setOpenKey(open ? row.key : null)
                  }}
                >
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm">
                      Kaldır
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Bekleyen iptali kaldır</AlertDialogTitle>
                      <AlertDialogDescription>{dialogDescription(row)}</AlertDialogDescription>
                    </AlertDialogHeader>
                    {warnExtended && (
                      <Alert variant="warning">
                        <AlertTriangle className="size-4" />
                        <AlertDescription>{PERIOD_EXTENDED_WARNING}</AlertDescription>
                      </Alert>
                    )}
                    {error && (
                      <p className="text-sm text-destructive-strong" role="alert">
                        {error}
                      </p>
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={isPending}>Vazgeç</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        disabled={isPending}
                        onClick={(event) => {
                          event.preventDefault()
                          remove(row)
                        }}
                      >
                        {isPending && <Loader2 className="size-4 animate-spin" />}
                        İptali kaldır
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </li>
          )
        })}
      </ul>

      {!isAccount && (
        <>
          <p className="break-words text-xs text-muted-foreground">
            İptaller hesap atölyesinde{accountName ? ` (${accountName})` : ""} tutulur; tüm şubeler için ortaktır.
          </p>
          <Button asChild variant="outline">
            <Link href={`/admin/workshops/${accountId}`}>Hesap atölyesine git</Link>
          </Button>
        </>
      )}
    </div>
  )
}
