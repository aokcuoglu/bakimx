"use client"

import { useId, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Download } from "lucide-react"
import { toast } from "sonner"
import { closeBranchAction } from "@/app/(app)/settings/plans/actions"
import Link from "next/link"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { addonRowId } from "@/lib/billing/addon-purchase"
import { BRANCH_EXPORT_DATASETS, type BranchExportDataset } from "@/lib/validations/branch"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"

export type BranchCloseSectionRow = {
  id: string
  name: string
  city: string
  blockers: { inService: number; openAppointments: number }
  warnings: {
    unpaidOrders: number
    stockItems: number
    lockedOutUsers: number
    openProcurementOrders: number
    openDepotOrders: number
  }
}

const EXPORT_LABELS: Record<BranchExportDataset, string> = {
  customers: "Müşteriler",
  vehicles: "Araçlar",
  orders: "İş emirleri",
  cashbox: "Kasa hareketleri",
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
  if (row.warnings.unpaidOrders > 0) {
    lines.push(
      `${row.warnings.unpaidOrders} iş emrinin tahsilatı tamamlanmadı; şube kapanınca bu kayıtlara erişemezsiniz`,
    )
  }
  if (row.warnings.stockItems > 0) lines.push(`Stokta ${row.warnings.stockItems} kalem var`)
  if (row.warnings.lockedOutUsers > 0) lines.push(`${row.warnings.lockedOutUsers} kullanıcı artık giriş yapamayacak`)
  if (row.warnings.openProcurementOrders > 0) {
    lines.push(
      `${row.warnings.openProcurementOrders} açık GetirBakım siparişi var; sipariş iptal edilmez ve teslim edilmeye devam eder, ancak şube kapanınca takip edemezsiniz`,
    )
  }
  if (row.warnings.openDepotOrders > 0) {
    lines.push(
      `${row.warnings.openDepotOrders} açık BakımX siparişi var; sipariş iptal edilmez, ancak şube kapanınca takip edemezsiniz`,
    )
  }
  return lines
}

/**
 * Ana şubenin "Şubeler" bölümü (#1176): kullanılmayan şube yumuşak kapatılır,
 * kullanılan şube hakkından düşer. Engeller (serviste iş emri, açık randevu)
 * onayı kaldırır; sunucu aynı kuralı kilit altında yeniden uygular. Açık
 * GetirBakım / BakımX depo siparişleri (#1200) yalnız uyarı satırıdır: kapatmayı
 * engellemez, siparişler iptal edilmez ve güncellemeleri işlenmeye devam eder.
 */
export function BranchCloseSection({
  branches,
  slotCancelAfterClose = false,
}: {
  branches: BranchCloseSectionRow[]
  /** Kapatma sonrası ek şube hakkı iptali gerçekten mümkün olacak mı (#1193); sayfa sunucu kuralıyla hesaplar. */
  slotCancelAfterClose?: boolean
}) {
  const router = useRouter()
  const headingId = useId()
  const exportTitleId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  // Başarıdan sonra tetikleyici satır listeden düşer; odak bölüm başlığına taşınır.
  const focusHeadingOnClose = useRef(false)
  // "Çoklu şube satırına git" bağlantısı: kapanış sonrası satır görünür ve odaklanır (#1193).
  const focusSlotRowOnClose = useRef(false)
  // Ayrı `open`: kapanış animasyonu boyunca son seçilen şube çizilmeye devam eder.
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<BranchCloseSectionRow | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const blockers = selected ? blockerLines(selected) : []
  const warnings = selected ? warningLines(selected) : []
  const blocked = blockers.length > 0

  function openFor(row: BranchCloseSectionRow) {
    focusHeadingOnClose.current = false
    focusSlotRowOnClose.current = false
    setError(null)
    setSelected(row)
    setOpen(true)
  }

  function confirm() {
    if (!selected || blocked) return
    const branchId = selected.id
    setError(null)
    startTransition(async () => {
      try {
        const result = await closeBranchAction({ workshopId: branchId })
        if (result.ok) {
          toast.success("Şube kapatıldı.")
          focusHeadingOnClose.current = true
          setOpen(false)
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
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="space-y-1">
        <h3 id={headingId} ref={headingRef} tabIndex={-1} className="text-sm font-semibold text-foreground outline-none">
          Şubeler
        </h3>
        <p className="text-xs leading-5 text-muted-foreground">
          Kapattığınız şube artık şube hakkınızdan sayılmaz; boşalan hakla yeni şube açabilirsiniz.
        </p>
      </div>
      <ul className="divide-y rounded-xl bg-card shadow-[inset_0_0_0_1px_var(--border)]">
        {branches.length === 0 && (
          <li className="px-4 py-3 text-sm text-muted-foreground">Kapatılabilecek açık şubeniz yok.</li>
        )}
        {branches.map((row) => (
          <li key={row.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{row.name}</p>
              {row.city && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{row.city}</p>}
            </div>
            <Button variant="outline" className="shrink-0" onClick={() => openFor(row)}>
              Şubeyi kapat<span className="sr-only"> {row.name}</span>
            </Button>
          </li>
        ))}
      </ul>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!pending) setOpen(next)
        }}
      >
        <DialogContent
          className="gap-5 sm:max-w-md"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            keepRef.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            if (focusSlotRowOnClose.current) {
              focusSlotRowOnClose.current = false
              event.preventDefault()
              // Kaydırma hash gezinmesinin Radix kaydırma kilidiyle yarışına bırakılmaz.
              const row = document.getElementById(addonRowId("multiBranch"))
              row?.scrollIntoView({ block: "start", behavior: "instant" })
              row?.focus({ preventScroll: true })
              return
            }
            if (!focusHeadingOnClose.current) return
            event.preventDefault()
            headingRef.current?.focus()
          }}
        >
          <DialogHeader>
            <DialogTitle>{selected ? `${selected.name} kapatılsın mı?` : "Şube kapatılsın mı?"}</DialogTitle>
            <DialogDescription>
              Bu işlemi kendiniz geri alamazsınız; yeniden açmak için destek ekibine yazmanız gerekir.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 text-sm text-muted-foreground">
            <p>
              Şubenin kayıtları silinmez ama şube kapalıyken görüntülenemez.
            </p>
            <p>
              Yalnız bu şubede çalışan kullanıcılar ve şubenin kullanıcı adıyla giren ustaları artık giriş yapamaz;
              başka şubesi olanlar orada çalışmaya devam eder. Bekleyen davetler iptal edilir.
            </p>
            {slotCancelAfterClose ? (
              <p>
                Ek şube hakkınız ücretlendirilmeye devam eder; boşalan hakla yeni şube açabilirsiniz. Kapattıktan sonra
                boşalan hakkı “Çoklu şube” satırından dönem sonunda iptal edebilirsiniz.{" "}
                <Button asChild variant="link" size="inline">
                  <Link
                    href={`#${addonRowId("multiBranch")}`}
                    onClick={() => {
                      if (pending) return
                      focusSlotRowOnClose.current = true
                      setOpen(false)
                    }}
                  >
                    “Çoklu şube” satırına git
                  </Link>
                </Button>
              </p>
            ) : (
              <p>Ek şube hakkınız ücretlendirilmeye devam eder; boşalan hakla yeni şube açabilirsiniz.</p>
            )}
          </div>

          {blocked && (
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

          {selected && (
            <div role="group" aria-labelledby={exportTitleId} className="space-y-2">
              <p id={exportTitleId} className="text-sm font-medium text-foreground">
                Kapatmadan önce verileri indirin
              </p>
              <p className="text-sm text-muted-foreground">
                Müşteriler, araçlar, iş emirleri ve kasa hareketleri; her dosya yalnız bu şubenin kayıtlarını içerir. CSV (Excel’de açılır).
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {BRANCH_EXPORT_DATASETS.map((dataset) => (
                  <Button key={dataset} asChild variant="outline">
                    <a href={`/api/branches/${selected.id}/export?type=${dataset}`} download>
                      <Download aria-hidden="true" />
                      {EXPORT_LABELS[dataset]}
                      <span className="sr-only"> CSV indir</span>
                    </a>
                  </Button>
                ))}
              </div>
            </div>
          )}

          {!blocked && warnings.length > 0 && (
            <div className="space-y-1 text-sm">
              <p className="font-medium text-foreground">Kapatmadan önce bilmeniz gerekenler:</p>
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

          <DialogFooter>
            <Button ref={keepRef} type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              {blocked ? "Tamam" : "Vazgeç"}
            </Button>
            {!blocked && (
              <Button type="button" variant="destructive" disabled={pending} onClick={confirm}>
                {pending ? "Kapatılıyor…" : "Şubeyi kapat"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
