"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useForm, useWatch } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { toast } from "sonner"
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
import { BranchClosedSessionNote } from "@/components/branches/branch-closed-session-note"
import { BranchSlotsExhaustedPanel } from "@/components/branches/branch-slots-exhausted-panel"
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
import type { SlotPreflight } from "@/lib/billing/branch-slot-preflight"
import { branchSlotCountLabel } from "@/lib/billing/branch-slots"
import { createBranchSchema, type CreateBranchInput } from "@/lib/validations/branch"
import { branchFetch, branchFetchErrorMessage, isBranchClosedSessionError } from "@/lib/branches/branch-closed-fetch"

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

/** Yenilemeden sonra forma dönülünce odağın gideceği ilk alan (adımın ilk kontrolü). */
const FIRST_FIELD_SELECTOR =
  'input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), button:not(:disabled)'

type RefreshFocus = "target" | "ifLost"

const SETUP_LABELS: Record<SetupPreferenceId, string> = {
  self_service: "Kendim kuracağım",
  data_migration: "Veri aktarımı istiyorum",
  call_me: "Beni arayın",
}

export function CreateBranchWizard({
  open,
  onOpenChange,
  returnFocusFallback,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Açıcı kapanışta DOM'dan kalkmışsa (mobil sheet) odağın döneceği öğe. */
  returnFocusFallback?: () => HTMLElement | null
}) {
  const [step, setStep] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [slots, setSlots] = useState<SlotPreflight | null>(null)
  const [preflightDone, setPreflightDone] = useState(false)
  // Yenileme (geri alma / 409 sonrası) paneli söküp spinner göstermez (#1180).
  const [refreshing, setRefreshing] = useState(false)
  // Reddedilen yerinde geri almanın iletisi; panel sökülse de (yenileme başarısız)
  // korunur ki aynı düğme yeniden sunulmasın (#1180).
  const [resumeError, setResumeError] = useState<string | null>(null)
  // Ön kontrol kurtarma reddiyle bittiyse (bayat kapalı-şube oturumu) sihirbaz yine
  // açık kapı yönünde çalışır ama kullanıcı nedenini görür (#1345).
  const [sessionClosed, setSessionClosed] = useState(false)
  const preflightAbort = useRef<AbortController | null>(null)
  // Yenileme bitince çalışacak iş (409 yolu) ve odağın nereye gideceği.
  const afterRefresh = useRef<((next: SlotPreflight | null) => void) | null>(null)
  const focusAfterRefresh = useRef<RefreshFocus | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const router = useRouter()

  // Hak durumu pencere her açıldığında okunur; başarısızlıkta sihirbaz yine çalışır
  // (sunucu 409 ile son sözü söyler), yani ön kontrol "açık kapı" yönünde hata verir.
  // Efektten de çağrıldığı için burada eşzamanlı setState yok (React Compiler);
  // yenileme bayrağını `refreshPreflight` kurar.
  const runAfterRefresh = useCallback((next: SlotPreflight | null) => {
    const after = afterRefresh.current
    afterRefresh.current = null
    after?.(next)
  }, [])

  const loadPreflight = useCallback(() => {
    preflightAbort.current?.abort()
    const controller = new AbortController()
    preflightAbort.current = controller
    branchFetch("/api/branches", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<SlotPreflight>) : null))
      .then((body) => {
        if (controller.signal.aborted) return
        setSlots(body)
        setSessionClosed(false)
        setPreflightDone(true)
        runAfterRefresh(body)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setSessionClosed(isBranchClosedSessionError(err))
        setSlots(null)
        setPreflightDone(true)
        runAfterRefresh(null)
      })
      .finally(() => {
        if (preflightAbort.current === controller) setRefreshing(false)
      })
  }, [runAfterRefresh])

  useEffect(() => {
    if (!open) return
    loadPreflight()
    return () => preflightAbort.current?.abort()
  }, [open, loadPreflight])

  // Yenileme bitince odak <body>'de kalmasın: panel görünüyorsa panele, form
  // görünüyorsa adımın ilk alanına. "ifLost" yalnız odak kaybolduysa taşır
  // (reddedilen geri almada odağı hata uyarısı alır).
  useEffect(() => {
    if (refreshing) return
    const mode = focusAfterRefresh.current
    if (!mode) return
    focusAfterRefresh.current = null
    const active = document.activeElement
    const lost = !active || active === document.body || !active.isConnected
    if (mode === "ifLost" && !lost) return
    if (panelRef.current) {
      panelRef.current.focus()
      return
    }
    formRef.current?.querySelector<HTMLElement>(FIRST_FIELD_SELECTOR)?.focus()
  }, [refreshing])

  function refreshPreflight(focus: RefreshFocus, after?: (next: SlotPreflight | null) => void) {
    afterRefresh.current = after ?? null
    focusAfterRefresh.current = focus
    setRefreshing(true)
    loadPreflight()
  }

  function handleResumed() {
    setResumeError(null)
    router.refresh()
    refreshPreflight("target")
  }

  function handleResumeFailed(message: string) {
    setResumeError(message)
    refreshPreflight("ifLost")
  }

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
  const city = useWatch({ control: form.control, name: "city" })
  const district = useWatch({ control: form.control, name: "district" })

  const stepFields = useMemo(() => {
    if (step === 0) return ["name", "phone", "city", "address"] as const
    if (step === 1) return ["sector", "teamSize"] as const
    return ["selectedModules", "setupPreference"] as const
  }, [step])

  function resetAndClose() {
    preflightAbort.current?.abort()
    afterRefresh.current = null
    focusAfterRefresh.current = null
    setRefreshing(false)
    setResumeError(null)
    setSessionClosed(false)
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
      const res = await branchFetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      })
      const body = (await res.json().catch(() => ({}))) as {
        error?: string
        code?: string
        workshop?: { name: string }
      }
      if (!res.ok) {
        // Bekleyen ek şube iptali (#1175): satın alma reddedilir. Ön kontrol yeniden
        // okunur ve sihirbaz "hak doldu" paneline geçer; geri alınabilir iptal orada
        // yerinde geri alınır, girilen değerler ve adım korunur (#1180).
        if (body.code === "branch_slots_cancel_pending") {
          const message = body.error || "Şube hakkınız doldu."
          refreshPreflight("target", (next) => {
            if (next && !next.canCreate) {
              toast.error(message)
              return
            }
            // Ön kontrol hak var diyor (ya da okunamadı) ama sunucu reddetti: panel
            // açılmaz, kullanıcı formda takılı kalmasın diye yol Paketler'dir.
            toast.error(message, {
              action: {
                label: "Paketler’e git",
                onClick: () => {
                  resetAndClose()
                  router.push(addonSectionHref())
                },
              },
            })
          })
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
    } catch (err) {
      toast.error(branchFetchErrorMessage(err, "Şube oluşturulamadı."))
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
      <DialogContent returnFocusFallback={returnFocusFallback} className="max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] gap-0 overflow-y-auto sm:max-w-xl">
        <DialogHeader className="border-b border-border pb-4">
          <DialogTitle>Yeni şube oluştur</DialogTitle>
          <DialogDescription>
            {exhausted ? "Şube hakkınız doldu." : `Adım ${step + 1}/${STEPS.length}: ${STEPS[step]?.description}`}
          </DialogDescription>
          {slots && (
            <p className="text-xs font-medium text-muted-foreground-strong">
              {branchSlotCountLabel({ used: slots.used, limit: slots.limit, pendingCancel: slots.pendingCancel?.quantity ?? 0 })}
              {slots.pendingCancel && !slots.pendingCancel.applying && ` · ${slots.pendingCancel.quantity} hak dönem sonunda kapanacak`}
            </p>
          )}
        </DialogHeader>

        {sessionClosed && <BranchClosedSessionNote className="pt-4" />}

        {!preflightDone ? (
          <div className="flex justify-center py-10">
            <BrandSpinner size={40} label="Şube hakkı kontrol ediliyor…" />
          </div>
        ) : slots && exhausted ? (
          <BranchSlotsExhaustedPanel
            slots={slots}
            refreshing={refreshing}
            resumeError={resumeError}
            panelRef={panelRef}
            onClose={resetAndClose}
            onResumed={handleResumed}
            onResumeFailed={handleResumeFailed}
          />
        ) : (
        <Form {...form}>
          <form
            ref={formRef}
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
                    disabled={submitting || refreshing}
                    onClick={() => setStep((s) => Math.max(0, s - 1))}
                  >
                    Geri
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" disabled={submitting || refreshing} onClick={resetAndClose}>
                    Vazgeç
                  </Button>
                )}
              </div>
              <Button type="submit" variant="foreground" disabled={submitting || refreshing}>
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
