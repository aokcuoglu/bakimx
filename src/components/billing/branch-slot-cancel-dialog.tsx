"use client"

import { useId, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useForm, useWatch } from "react-hook-form"
import { toast } from "sonner"
import { cancelBranchSlotsAtPeriodEnd } from "@/app/(app)/billing/addon-actions"
import { QuantityStepper } from "@/components/shared/quantity-stepper"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { formatTrLongDate } from "@/lib/format-date"
import { branchSlotCancelSchema, type BranchSlotCancelValues } from "@/lib/validations/addon-order"
import { typedResolver } from "@/lib/validations/resolver"

/**
 * Ek şube hakkını dönem sonunda iptal etme penceresi (#1122). Üst sınır
 * (`max`) yalnız arayüz kolaylığıdır; sunucu kullanımı kilit altında yeniden
 * sayar. İade yapılmadığını ve iptal edilecek haklarla yeni şube açılamayacağını
 * açıkça söyler.
 */
export function BranchSlotCancelDialog({
  max,
  effectiveAt,
  open,
  onOpenChange,
}: {
  max: number
  effectiveAt: Date | string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const labelId = useId()
  const keepRef = useRef<HTMLButtonElement>(null)
  const form = useForm<BranchSlotCancelValues, unknown, BranchSlotCancelValues>({
    resolver: typedResolver<BranchSlotCancelValues>(branchSlotCancelSchema),
    defaultValues: { quantity: 1 },
  })
  const watched = useWatch({ control: form.control, name: "quantity" })
  const quantity = Math.min(Math.max(1, watched ?? 1), Math.max(1, max))

  async function submit(values: BranchSlotCancelValues) {
    setBusy(true)
    setError(null)
    try {
      const result = await cancelBranchSlotsAtPeriodEnd({ quantity })
      if (result.ok) {
        toast.success(`${quantity} ek şube hakkı dönem sonunda iptal edilecek.`)
        onOpenChange(false)
        router.refresh()
      } else setError(result.error)
    } catch {
      setError("İptal kaydedilemedi. Lütfen tekrar deneyin.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
      <DialogContent
        className="gap-5 sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          keepRef.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>Ek şube hakkı dönem sonunda iptal edilsin mi?</DialogTitle>
          <DialogDescription>
            Seçtiğiniz haklar {formatTrLongDate(effectiveAt)} tarihine kadar hesabınızda kalır; bu tarihte kapanır ve
            yenilemede ücretlendirilmez. Ödenen döneme ait ücret iade edilmez. İptal edilecek haklarla yeni şube açılamaz.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-5">
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <section className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between" aria-labelledby={labelId}>
              <div className="min-w-0">
                <p id={labelId} className="text-sm font-medium">İptal edilecek hak</p>
                <p className="text-xs leading-5 text-muted-foreground">
                  En fazla {max} hak iptal edilebilir. Kullanımdaki haklar için önce şubenin kapatılması gerekir.
                </p>
              </div>
              <QuantityStepper
                value={quantity}
                min={1}
                max={Math.max(1, max)}
                onChange={(n) => form.setValue("quantity", n, { shouldValidate: true })}
                label="İptal edilecek hak adedi"
                decreaseLabel="Bir azalt"
                increaseLabel="Bir artır"
                disabled={busy}
              />
            </section>
            <DialogFooter>
              <Button ref={keepRef} type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
                Vazgeç
              </Button>
              <Button type="submit" variant="destructive" disabled={busy || max < 1}>
                {busy ? "Kaydediliyor…" : "Dönem sonunda iptal et"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
