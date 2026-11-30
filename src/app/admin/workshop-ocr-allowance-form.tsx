"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import { AlertCircle, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { setWorkshopOcrExtraScans } from "@/app/admin/actions"
import { formatNumber } from "@/lib/format"
import { formatTrLongDate } from "@/lib/format-date"
import { zodResolver } from "@hookform/resolvers/zod"
import {
  MAX_OCR_EXTRA_SCANS,
  ocrExtraScansFormSchema,
  type OcrExtraScansFormInput,
  type OcrExtraScansFormValues,
} from "@/lib/validations/workshop-addons"

interface WorkshopOcrAllowanceFormProps {
  workshopId: string
  /** Hesabın bu ay geçerli ek tarama hakkı (ay dönmüşse 0). */
  extraScans: number
  /** Ticari adil kullanım sınırı (`ADDON_OCR_FAIR_USE_LIMIT`). */
  baseLimit: number
  /** Bu ay hesap genelinde sağlayıcıya giden ruhsat okuması. */
  used: number
  /** Ek hakkın ve sayacın sıfırlandığı an (sonraki İstanbul ayının 1'i). */
  renewsAt: Date
  /** Sayfadaki atölye hesap atölyesi mi; değilse alan salt okunur. */
  isAccount: boolean
  accountId: string
  accountName: string | null
}

/**
 * Admin atölye detayında ek ruhsat okuma hakkı (#1113). Değer mutlaktır ve
 * yalnız bu ay geçerlidir; sunucu (`setWorkshopOcrExtraScans`) kuralları kendisi
 * doğrular, buradaki zod hızlı geri bildirim içindir. Şube sayfasında yazma yok:
 * hak hesap atölyesinde tutulur, oraya bağlantı verilir.
 */
export function WorkshopOcrAllowanceForm({
  workshopId,
  extraScans,
  baseLimit,
  used,
  renewsAt,
  isAccount,
  accountId,
  accountName,
}: WorkshopOcrAllowanceFormProps) {
  const [isPending, startTransition] = useTransition()
  const [serverError, setServerError] = useState("")

  const form = useForm<OcrExtraScansFormInput, unknown, OcrExtraScansFormValues>({
    resolver: zodResolver(ocrExtraScansFormSchema),
    defaultValues: { ocrExtraScans: extraScans },
  })

  const usage = (
    <p className="text-xs text-muted-foreground">
      Bu ay kullanılan: {formatNumber(used)} / {formatNumber(baseLimit + extraScans)} tarama (hesap geneli)
    </p>
  )

  if (!isAccount) {
    return (
      <div className="space-y-3">
        {usage}
        <p className="text-sm">
          Ek ruhsat okuma hakkı (bu ay): <span className="font-medium">{formatNumber(extraScans)}</span>
        </p>
        <p className="break-words text-xs text-muted-foreground">
          Ek hak hesap atölyesinde{accountName ? ` (${accountName})` : ""} tanımlanır; tüm şubeler için ortaktır.
        </p>
        <Button asChild variant="outline">
          <Link href={`/admin/workshops/${accountId}`}>Hesap atölyesine git</Link>
        </Button>
      </div>
    )
  }

  function onSubmit(values: OcrExtraScansFormValues) {
    setServerError("")
    if (values.ocrExtraScans === form.formState.defaultValues?.ocrExtraScans) {
      toast.info("Değişiklik yok.")
      return
    }
    startTransition(async () => {
      const result = await setWorkshopOcrExtraScans(workshopId, values.ocrExtraScans)
      if (!result.ok) {
        setServerError(result.error)
        toast.error(result.error)
        return
      }
      form.reset(values)
      toast.success("Ek ruhsat okuma hakkı kaydedildi")
    })
  }

  return (
    <div className="space-y-4">
      {usage}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField
            control={form.control}
            name="ocrExtraScans"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Ek ruhsat okuma hakkı (bu ay)</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    onChange={(event) =>
                      field.onChange(event.target.value === "" ? undefined : event.target.valueAsNumber)
                    }
                    type="number"
                    inputMode="numeric"
                    step="1"
                    min={0}
                    max={MAX_OCR_EXTRA_SCANS}
                    placeholder="0"
                    disabled={isPending}
                  />
                </FormControl>
                <FormDescription>
                  Adil kullanım sınırının ({formatNumber(baseLimit)}) üzerine eklenir; yalnız bu ay geçerlidir ve{" "}
                  {formatTrLongDate(renewsAt)} tarihinde kendiliğinden sıfırlanır. 0 = ek hak yok.
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button variant="foreground" type="submit" disabled={isPending}>
            {isPending && <Loader2 className="size-4 animate-spin" />}
            Kaydet
          </Button>
        </form>
      </Form>

      {serverError && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      )}
    </div>
  )
}
