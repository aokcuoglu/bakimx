"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useForm, useWatch } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { CityDistrictFields } from "@/components/shared/forms/city-district-fields"
import {
  BASE_RECOMMENDED_MODULES,
  REGISTER_MODULE_IDS,
  REGISTER_SECTOR_IDS,
  SETUP_PREFERENCE_IDS,
  TEAM_SIZE_IDS,
  type RegisterModuleId,
  type RegisterSectorId,
  type SetupPreferenceId,
  type TeamSizeId,
} from "@/lib/register-onboarding"
import { addonPurchaseHref, addonSectionHref } from "@/lib/billing/addon-purchase"
import type { BranchPurchaseAvailability } from "@/lib/billing/branch-slots"
import { formatTrLongDate } from "@/lib/format-date"
import { createBranchSchema, type CreateBranchInput } from "@/lib/validations/branch"

const STEPS = [
  { title: "Şube bilgileri", description: "Ad, iletişim ve adres" },
  { title: "Sektör ve ekip", description: "İş kolu ve ekip büyüklüğü" },
  { title: "Modüller", description: "Bu şubede kullanacağınız alanlar" },
] as const

const SECTOR_LABELS: Record<RegisterSectorId, string> = {
  auto_service: "Oto Servis",
  mechanical_service: "Mekanik Servis",
  body_paint: "Kaporta & Boya",
  spare_parts: "Yedek Parça",
  tire_service: "Lastik / Rot / Balans",
  auto_electric: "Oto Elektrik",
}

const TEAM_LABELS: Record<TeamSizeId, string> = {
  solo: "Sadece ben",
  "2_5": "2–5 kişi",
  "6_10": "6–10 kişi",
  "11_25": "11–25 kişi",
  "26_50": "26–50 kişi",
  "50_plus": "50+ kişi",
}

const MODULE_LABELS: Record<RegisterModuleId, string> = {
  customers_vehicles: "Müşteri & araç",
  work_orders: "Araç kabulleri",
  appointments: "Randevular",
  reports: "Raporlar",
  stock_parts: "Stok / parça",
  quotes: "Teklifler",
  cashbox: "Kasa",
  suppliers: "Tedarikçiler",
  reminders: "Hatırlatmalar",
  communications: "İletişim",
  digital_intake: "Dijital kabul",
  service_passport: "Servis pasaportu",
}

const SETUP_LABELS: Record<SetupPreferenceId, string> = {
  self_service: "Kendim kuracağım",
  data_migration: "Veri aktarımı istiyorum",
  call_me: "Beni arayın",
}

/** GET /api/branches'teki bekleyen ek şube iptali (#1175); tarih ISO dizesi. */
type PendingCancelPreflight = {
  quantity: number
  effectiveAt: string
  resumable: boolean
  /** Tarih geçti, cron henüz uygulamadı. */
  applying: boolean
}

type SlotPreflight = {
  used: number
  limit: number
  canCreate: boolean
  purchase: BranchPurchaseAvailability
  pendingCancel: PendingCancelPreflight | null
}

const EXHAUSTED_NOTE: Record<Exclude<BranchPurchaseAvailability, "available" | "cancelPending">, string> = {
  notAccount: "Ana şubeden yönetilir. Ek şube hakkını ana şubenin yöneticisi satın alır.",
  needsPackage: "Ek şube hakkı almak için önce ücretli Servis Paketi gerekir.",
  noPermission: "Ek şube hakkını yalnızca yöneticiniz satın alabilir; lütfen onunla görüşün.",
  maxReached: "En fazla 20 ek şube hakkı alınabilir.",
}

/**
 * Bekleyen ek şube iptalinde (#1175) neden yeni şube açılamadığı. Sunucu iptal
 * beklerken yeni hak satmaz; yol satın alma değil Ayarlar → Paketler'dir.
 */
function cancelPendingNote(pending: PendingCancelPreflight | null): string {
  if (!pending) return "Bekleyen bir ek şube hakkı iptaliniz var. Ayrıntılar Ayarlar → Paketler’de."
  if (pending.applying) return "Ek şube hakkı iptaliniz uygulanıyor; birkaç dakika sonra tekrar deneyin."
  if (pending.resumable) {
    return `Dönem sonunda iptal edilecek ${pending.quantity} ek şube hakkınız var; bu haklarla yeni şube açılamaz. Yeni şube için Ayarlar → Paketler’de “İptali geri al” düğmesine dokunun.`
  }
  return `Ek şube hakkı iptaliniz ${formatTrLongDate(pending.effectiveAt)} tarihinde uygulanacak. İptal edilen haklarla yeni şube açılamaz; o tarihe kadar yeni hak da alınamaz.`
}

function exhaustedNote(slots: SlotPreflight): string {
  if (slots.purchase === "available") {
    return "Tüm şube haklarınız kullanıldı. Yeni şube için ek şube hakkı gerekir."
  }
  if (slots.purchase === "cancelPending") return cancelPendingNote(slots.pendingCancel)
  return EXHAUSTED_NOTE[slots.purchase]
}

export function CreateBranchWizard({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [step, setStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [slots, setSlots] = useState<SlotPreflight | null>(null)
  const [preflightDone, setPreflightDone] = useState(false)
  const router = useRouter()

  // Hak durumu pencere her açıldığında okunur; başarısızlıkta sihirbaz yine çalışır
  // (sunucu 409 ile son sözü söyler), yani ön kontrol "açık kapı" yönünde hata verir.
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    fetch("/api/branches", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<SlotPreflight>) : null))
      .then((body) => {
        setSlots(body)
        setPreflightDone(true)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setSlots(null)
        setPreflightDone(true)
      })
    return () => controller.abort()
  }, [open])

  const form = useForm<CreateBranchInput>({
    resolver: zodResolver(createBranchSchema),
    defaultValues: {
      name: "",
      phone: "",
      city: "",
      district: "",
      address: "",
      sector: "auto_service",
      businessFeatures: [],
      teamSize: "2_5",
      selectedModules: [...BASE_RECOMMENDED_MODULES],
      setupPreference: "self_service",
    },
    mode: "onSubmit",
  })

  const exhausted = slots !== null && !slots.canCreate
  // Paketler yönlendirmesi yalnız orada "İptali geri al" kullanılabiliyorsa anlamlı (#1175).
  const cancelResumable = slots?.pendingCancel?.resumable === true
  const city = useWatch({ control: form.control, name: "city" })
  const district = useWatch({ control: form.control, name: "district" })

  const stepFields = useMemo(() => {
    if (step === 0) return ["name", "phone", "city", "address"] as const
    if (step === 1) return ["sector", "teamSize"] as const
    return ["selectedModules", "setupPreference"] as const
  }, [step])

  function resetAndClose() {
    setStep(0)
    setSlots(null)
    setPreflightDone(false)
    form.reset()
    onOpenChange(false)
  }

  async function goNext() {
    const ok = await form.trigger([...stepFields])
    if (!ok) return
    if (step < STEPS.length - 1) {
      setStep((s) => s + 1)
      return
    }
    await onSubmit(form.getValues())
  }

  async function onSubmit(values: CreateBranchInput) {
    setSubmitting(true)
    try {
      const res = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      })
      const body = (await res.json().catch(() => ({}))) as {
        error?: string
        code?: string
        resumable?: boolean
        workshop?: { name: string }
      }
      if (!res.ok) {
        // Bekleyen ek şube iptali (#1175): satın alma reddedilir. Yalnız geri alınabilir
        // iptalde Ayarlar → Paketler'e götürülür; orada "İptali geri al" vardır.
        if (body.code === "branch_slots_cancel_pending") {
          const message = body.error || "Şube hakkınız doldu."
          if (body.resumable === true) {
            toast.error(message, {
              action: {
                label: "Paketler’e git",
                onClick: () => {
                  resetAndClose()
                  router.push(addonSectionHref())
                },
              },
            })
          } else {
            toast.error(message)
          }
          return
        }
        if (body.code === "branch_slots_exhausted") {
          toast.error(body.error || "Şube hakkınız doldu.", {
            action: {
              label: "Ek şube hakkı satın al",
              onClick: () => {
                resetAndClose()
                router.push(addonPurchaseHref("multiBranch"))
              },
            },
          })
          return
        }
        toast.error(body.error || "Şube oluşturulamadı.")
        return
      }
      toast.success(`${body.workshop?.name ?? "Şube"} oluşturuldu.`)
      resetAndClose()
      // Hard navigate so layout memberships + session mirror reload together.
      window.location.assign("/dashboard")
    } catch {
      toast.error("Şube oluşturulamadı.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) resetAndClose()
        else onOpenChange(true)
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] gap-0 overflow-y-auto sm:max-w-xl">
        <DialogHeader className="border-b border-border pb-4">
          <DialogTitle>Yeni şube oluştur</DialogTitle>
          <DialogDescription>
            {exhausted ? "Şube hakkınız doldu." : `Adım ${step + 1}/${STEPS.length}: ${STEPS[step]?.description}`}
          </DialogDescription>
          {slots && (
            <p className="text-xs font-medium text-muted-foreground-strong">
              Kullanılan {slots.used} / {slots.limit} şube hakkı
            </p>
          )}
        </DialogHeader>

        {!preflightDone ? (
          <div className="flex justify-center py-10">
            <BrandSpinner size={40} label="Şube hakkı kontrol ediliyor…" />
          </div>
        ) : slots && exhausted ? (
          <div className="space-y-4 py-5">
            <Alert variant="warning">
              <AlertTriangle />
              <AlertDescription>{exhaustedNote(slots)}</AlertDescription>
            </Alert>
            <DialogFooter className="gap-2 border-t border-border pt-4">
              <Button type="button" variant="ghost" onClick={resetAndClose}>
                {slots.purchase === "cancelPending" && !cancelResumable ? "Kapat" : "Vazgeç"}
              </Button>
              {slots.purchase === "available" && (
                <Button asChild variant="foreground">
                  <Link href={addonPurchaseHref("multiBranch")} onClick={resetAndClose}>
                    Ek şube hakkı satın al
                  </Link>
                </Button>
              )}
              {slots.purchase === "cancelPending" && cancelResumable && (
                <Button asChild variant="foreground">
                  <Link href={addonSectionHref()} onClick={resetAndClose}>
                    Paketler’e git
                  </Link>
                </Button>
              )}
            </DialogFooter>
          </div>
        ) : (
        <Form {...form}>
          <form
            className="space-y-5 py-5"
            onSubmit={(event) => {
              event.preventDefault()
              void goNext()
            }}
          >
            {step === 0 ? (
              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Şube adı</FormLabel>
                      <FormControl>
                        <Input placeholder="Örn. BakımX Kadıköy" autoFocus {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Telefon</FormLabel>
                      <FormControl>
                        <Input placeholder="05xx xxx xx xx" inputMode="tel" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <CityDistrictFields
                  city={city || ""}
                  district={district || ""}
                  onCityChange={(nextCity) => {
                    form.setValue("city", nextCity, { shouldValidate: true })
                    form.setValue("district", "")
                  }}
                  onDistrictChange={(nextDistrict) => {
                    form.setValue("district", nextDistrict, { shouldValidate: true })
                  }}
                  cityError={form.formState.errors.city?.message}
                  districtError={form.formState.errors.district?.message}
                />
                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Adres</FormLabel>
                      <FormControl>
                        <Textarea rows={2} placeholder="Mahalle, sokak, no" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            ) : null}

            {step === 1 ? (
              <div className="space-y-5">
                <FormField
                  control={form.control}
                  name="sector"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Sektör</FormLabel>
                      <FormControl>
                        <ToggleGroup
                          type="single"
                          value={field.value}
                          onValueChange={(value) => {
                            if (value) field.onChange(value as RegisterSectorId)
                          }}
                          variant="outline"
                          size="control"
                          aria-label="Sektör"
                          className="flex-wrap justify-start"
                        >
                          {REGISTER_SECTOR_IDS.map((id) => (
                            <ToggleGroupItem key={id} value={id}>
                              {SECTOR_LABELS[id]}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="teamSize"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Ekip büyüklüğü</FormLabel>
                      <FormControl>
                        <ToggleGroup
                          type="single"
                          value={field.value}
                          onValueChange={(value) => {
                            if (value) field.onChange(value as TeamSizeId)
                          }}
                          variant="outline"
                          size="control"
                          aria-label="Ekip büyüklüğü"
                          className="flex-wrap justify-start"
                        >
                          {TEAM_SIZE_IDS.map((id) => (
                            <ToggleGroupItem key={id} value={id}>
                              {TEAM_LABELS[id]}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            ) : null}

            {step === 2 ? (
              <div className="space-y-5">
                <FormField
                  control={form.control}
                  name="selectedModules"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Modüller</FormLabel>
                      <FormControl>
                        <ToggleGroup
                          type="multiple"
                          variant="outline"
                          size="control"
                          value={field.value}
                          onValueChange={(value) => field.onChange(value as RegisterModuleId[])}
                          aria-label="Modüller"
                          className="grid w-full gap-2 sm:grid-cols-2"
                        >
                          {REGISTER_MODULE_IDS.map((id) => (
                            <ToggleGroupItem key={id} value={id} className="justify-start">
                              {MODULE_LABELS[id]}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="setupPreference"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Kurulum tercihi</FormLabel>
                      <FormControl>
                        <ToggleGroup
                          type="single"
                          value={field.value}
                          onValueChange={(value) => {
                            if (value) field.onChange(value as SetupPreferenceId)
                          }}
                          variant="outline"
                          size="control"
                          aria-label="Kurulum tercihi"
                          className="w-full flex-col items-stretch sm:flex-row sm:flex-wrap"
                        >
                          {SETUP_PREFERENCE_IDS.map((id) => (
                            <ToggleGroupItem key={id} value={id} className="sm:flex-1">
                              {SETUP_LABELS[id]}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            ) : null}

            <DialogFooter className="gap-2 border-t border-border pt-4 sm:justify-between">
              <div className="flex gap-2">
                {step > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={submitting}
                    onClick={() => setStep((s) => Math.max(0, s - 1))}
                  >
                    Geri
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" disabled={submitting} onClick={resetAndClose}>
                    Vazgeç
                  </Button>
                )}
              </div>
              <Button type="submit" variant="foreground" disabled={submitting}>
                {step < STEPS.length - 1 ? "Devam" : submitting ? "Oluşturuluyor…" : "Şubeyi oluştur"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}
