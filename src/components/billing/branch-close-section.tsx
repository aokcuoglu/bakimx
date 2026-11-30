"use client"

import { Fragment, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { closeBranchAction } from "@/app/(app)/settings/plans/actions"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemSeparator, ItemTitle } from "@/components/ui/item"

export type BranchCloseSectionRow = {
  id: string
  name: string
  city: string
  blockers: { inService: number; openAppointments: number }
  warnings: { unpaidOrders: number; stockItems: number; members: number }
}

function blockerLines(row: BranchCloseSectionRow): string[] {
  const lines: string[] = []
  if (row.blockers.inService > 0) lines.push(`Serviste ${row.blockers.inService} iş emri var — teslim edin ya da iptal edin.`)
  if (row.blockers.openAppointments > 0) {
    lines.push(`${row.blockers.openAppointments} açık randevu var — iptal edin ya da tamamlayın.`)
  }
  return lines
}

function warningLines(row: BranchCloseSectionRow): string[] {
  const lines: string[] = []
  if (row.warnings.unpaidOrders > 0) lines.push(`${row.warnings.unpaidOrders} tahsil edilmemiş iş emri`)
  if (row.warnings.stockItems > 0) lines.push(`${row.warnings.stockItems} stok kalemi`)
  if (row.warnings.members > 0) lines.push(`${row.warnings.members} erişimi kapanacak kullanıcı`)
  return lines
}

/**
 * Ana şubenin "Şubeler" bölümü (#1176): kullanılmayan şube yumuşak kapatılır,
 * kullanılan şube hakkından düşer. Engeller (serviste iş emri, açık randevu)
 * onayı kilitler; sunucu aynı kuralı kilit altında yeniden uygular.
 */
export function BranchCloseSection({ branches }: { branches: BranchCloseSectionRow[] }) {
  const router = useRouter()
  const [selected, setSelected] = useState<BranchCloseSectionRow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const blockers = selected ? blockerLines(selected) : []
  const warnings = selected ? warningLines(selected) : []

  function openFor(row: BranchCloseSectionRow) {
    setError(null)
    setSelected(row)
  }

  function confirm() {
    if (!selected) return
    const branchId = selected.id
    setError(null)
    startTransition(async () => {
      try {
        const result = await closeBranchAction({ workshopId: branchId })
        if (result.ok) {
          toast.success("Şube kapatıldı.")
          setSelected(null)
          router.refresh()
        } else {
          setError(result.error)
        }
      } catch {
        setError("Şube kapatılamadı. Lütfen tekrar deneyin.")
      }
    })
  }

  return (
    <Card role="region" aria-labelledby="subeler-baslik">
      <CardHeader>
        <CardTitle id="subeler-baslik">Şubeler</CardTitle>
        <CardDescription>
          Kullanmadığınız şubeyi kapatın; kapatılan şube kullanılan şube hakkından düşer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup>
          {branches.map((row, index) => (
            <Fragment key={row.id}>
              {index > 0 && <ItemSeparator />}
              <Item size="sm">
                <ItemContent>
                  <ItemTitle>{row.name}</ItemTitle>
                  {row.city && <ItemDescription>{row.city}</ItemDescription>}
                </ItemContent>
                <ItemActions>
                  <Button variant="outline" onClick={() => openFor(row)}>
                    Şubeyi kapat
                  </Button>
                </ItemActions>
              </Item>
            </Fragment>
          ))}
        </ItemGroup>
      </CardContent>

      <AlertDialog
        open={selected != null}
        onOpenChange={(next) => {
          if (!next && !pending) setSelected(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{selected ? `${selected.name} kapatılsın mı?` : "Şube kapatılsın mı?"}</AlertDialogTitle>
            <AlertDialogDescription>
              Veriler silinmez. Şube kullanıcılarının erişimi kapanır, bekleyen davetler iptal edilir. Şubeyi yeniden
              açmak için destek ekibiyle görüşün.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {blockers.length > 0 && (
            <Alert variant="warning">
              <AlertTitle>Şube şu an kapatılamaz</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {blockers.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {warnings.length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="font-medium">Kapatmadan önce bilin:</p>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {warnings.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Vazgeç</AlertDialogCancel>
            <Button variant="destructive" disabled={pending || blockers.length > 0} onClick={confirm}>
              {pending ? "Kapatılıyor…" : "Şubeyi kapat"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
