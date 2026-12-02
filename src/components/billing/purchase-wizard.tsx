"use client"

import { useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { useForm } from "react-hook-form"
import Link from "next/link"
import { AlertTriangle, ChevronLeft, ChevronRight, CheckCircle2, Landmark, Copy, CreditCard } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Form } from "@/components/ui/form"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { BillingCycleToggle } from "./billing-cycle-toggle"
import { cn } from "@/lib/utils"
import { typedResolver } from "@/lib/validations/resolver"
import {
  checkoutInAppSchema,
  type CheckoutInAppValues,
} from "@/lib/validations/billing"
import { ADDON_CATALOG, SERVICE_PACKAGE } from "@/lib/plans-catalog"
import { getPlanPriceMinor, formatMinor } from "@/lib/billing/pricing"
import { createBillingOrder } from "@/app/(app)/billing/actions"
import { getSeatLimit, type PlanTier } from "@/lib/plan"
import type { HavaleInfo } from "@/lib/billing/provider"
import { BrandRail } from "@/components/billing/brand-rail"
import { OrderSummaryLines } from "@/components/billing/order-summary-lines"
import { CardPaymentPanel } from "@/components/billing/card-payment-panel"
import { ADDON_SELECT_DESCRIPTION, ADDON_SELECT_HEADING, AddonSelect, BranchSlotSelect } from "@/components/billing/addon-select"
import { priceRenewalOrderAddonLines, type AddonOrderKey } from "@/lib/billing/addon-pricing"
import { getPlanPackage } from "@/lib/plans-catalog"
import { trackMarketingEvent } from "@/lib/marketing-analytics"
import { getDiscountedPlanPriceMinor } from "@/lib/billing/referral-discount"

type Cycle = "monthly" | "yearly"
type PayMethod = "card" | "havale"

const STEPS = ["Paket", "Fatura Bilgisi", "Özet"]

export function PurchaseWizard({
  initialCycle = "monthly",
  initialStep = 0,
  ownedTier = null,
  havale,
  defaultInvoiceTitle = "",
  seatUsage,
  extraSeats = 0,
  referralDiscountBps = 0,
  paidAddonKeys = [],
  paidBranchSlots = 0,
  offerableAddonKeys = [],
  trialOpenAddonKeys = [],
  maxBranchSlots = 0,
  planLocked = false,
}: {
  initialCycle?: Cycle
  initialStep?: number
  /** Workshop's currently active tier (inapp only) — can't be re-purchased. */
  ownedTier?: PlanTier | null
  havale: HavaleInfo
  defaultInvoiceTitle?: string
  seatUsage?: { activeUsers: number; pendingInvites: number; used: number }
  extraSeats?: number
  referralDiscountBps?: number
  /** Hesapta satın alınmış ek özellikler; yenilemede pakete eklenir (#1049). */
  paidAddonKeys?: readonly string[]
  paidBranchSlots?: number
  /** Paketle aynı ödemede seçtirilecek ek özellikler (#1053); sunucuda hesaplanır. */
  offerableAddonKeys?: readonly AddonOrderKey[]
  /** Sunulanlardan denemede şu an açık olanlar (ipucu). */
  trialOpenAddonKeys?: readonly AddonOrderKey[]
  /** İlk satın almada eklenebilecek en çok ek şube hakkı (#1121); açık dönemde ve şubede 0. */
  maxBranchSlots?: number
  /** Plan süresi dolmuş (#1325): (app) grubuna bağlantı verilemez, oturum kapanır. */
  planLocked?: boolean
}) {
  const [step, setStep] = useState(initialStep)
  // Satışta tek paket var (#782); sihirbaz yalnız dönemi seçtirir.
  const pkg = SERVICE_PACKAGE
  const tier = pkg.tier
  const [cycle, setCycle] = useState<Cycle>(initialCycle)
  const [method, setMethod] = useState<PayMethod>("card")
  // #1053: hiçbiri önceden seçili değil; seçilenler paket tutarına canlı eklenir.
  const [selectedAddons, setSelectedAddons] = useState<AddonOrderKey[]>([])
  // #1121: seçilen ek şube adedi yenilenen ücretli hakla tek kalemde toplanır (sunucuyla aynı).
  const [selectedBranchSlots, setSelectedBranchSlots] = useState(0)
  const orderAddonLines = priceRenewalOrderAddonLines({
    renewal: { keys: paidAddonKeys, paidBranchSlots },
    selectedKeys: selectedAddons,
    addedBranchSlots: selectedBranchSlots,
    cycle,
  })
  const hasAddonLines = orderAddonLines.length > 0
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState<{
    reference: string
    amountMinor: number
    method: PayMethod
  } | null>(null)
  const submitRef = useRef(false)

  const form = useForm<CheckoutInAppValues>({
    resolver: typedResolver(checkoutInAppSchema),
    defaultValues: {
      tier,
      cycle: initialCycle,
      invoiceTitle: defaultInvoiceTitle,
      taxNumber: "",
      taxOffice: "",
    },
    mode: "onChange",
  })
  const { register, trigger, getValues, formState } = form
  const reduce = useReducedMotion()
  const targetSeatLimit = getSeatLimit(tier, extraSeats)
  const excessSeatCount = Math.max(0, (seatUsage?.used ?? 0) - targetSeatLimit)

  async function next(fields: (keyof CheckoutInAppValues)[]) {
    setError("")
    // keep tier/cycle in the form payload
    form.setValue("tier", tier)
    form.setValue("cycle", cycle)
    const valid = fields.length === 0 ? true : await trigger(fields)
    if (valid) setStep((s) => s + 1)
  }

  async function submit() {
    if (submitRef.current) return
    submitRef.current = true
    setError("")
    setLoading(true)
    try {
      const effectiveMethod: PayMethod = method
      const values = getValues()
      const res = await createBillingOrder({
        tier,
        cycle,
        method: effectiveMethod,
        invoiceTitle: String(values.invoiceTitle ?? ""),
        taxNumber: String(values.taxNumber ?? ""),
        taxOffice: String(values.taxOffice ?? ""),
        addons: selectedAddons,
        branchSlots: selectedBranchSlots,
      })
      if (res.ok) {
        trackMarketingEvent("purchase_submitted", { plan_tier: tier, billing_cycle: cycle, payment_method: res.method })
        setDone({ reference: res.reference, amountMinor: res.amountMinor, method: res.method })
      } else setError(res.error)
    } catch {
      setError("Bir hata oluştu. Lütfen tekrar deneyin.")
    } finally {
      submitRef.current = false
      setLoading(false)
    }
  }

  const frameClass = "grid min-h-[100dvh] md:grid-cols-[minmax(0,360px)_minmax(0,1fr)]"
  const formColClass = "px-5 py-8 sm:px-8 md:px-12 md:py-14"

  return (
    <div className={frameClass}>
      <BrandRail tier={tier} cycle={cycle} step={done ? 2 : step} referralDiscountBps={referralDiscountBps} addonLines={orderAddonLines} planLocked={planLocked} />

      <div className={cn("flex flex-col bg-background", formColClass)}>
        {/* my-auto: boş alan varsa dikey ortalar, içerik taşarsa kırpmadan üstten başlar */}
        <div className="mx-auto w-full max-w-md md:my-auto">
          {done ? (
            done.method === "card" ? (
              <CardPaymentPanel
                reference={done.reference}
                amountMinor={done.amountMinor}
                planLabel={planLabelFor(tier, cycle, hasAddonLines)}
              />
            ) : (
              <DonePanel done={done} havale={havale} withAddons={hasAddonLines} planLocked={planLocked} />
            )
          ) : (
            <>
              {/* ilerleme */}
              <div className="mb-6">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">
                    Adım {step + 1} / {STEPS.length}
                  </span>
                  <span className="text-xs text-muted-foreground">{STEPS[step]}</span>
                </div>
                <div className="flex gap-1.5">
                  {STEPS.map((s, i) => (
                    <div
                      key={s}
                      className={cn(
                        "h-1.5 flex-1 rounded-full transition-colors",
                        i <= step ? "bg-primary" : "bg-muted",
                      )}
                    />
                  ))}
                </div>
              </div>

              {error && (
                <Alert variant="destructive" className="mb-4">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <Form {...form}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={step}
                  initial={reduce ? false : { opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, x: -14 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                >
                  {/* Step 0: plan + cycle */}
                  {step === 0 && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-bold text-foreground">Dönem seçin</h2>
                      <BillingCycleToggle fullWidth value={cycle} onChange={setCycle} yearlyHint="2 ay bedava" />
                      <section aria-label={pkg.name} className="flex items-start justify-between gap-3 rounded-xl border border-primary bg-primary/5 p-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-foreground">{pkg.name}</p>
                            {ownedTier === tier && (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary-strong">
                                Mevcut paketiniz — Yenile
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {pkg.tagline} · {pkg.seats} kullanıcı
                          </p>
                        </div>
                        <div className="ml-3 shrink-0 text-right">
                          {referralDiscountBps > 0 && (
                            <s className="block text-xs text-muted-foreground">{formatMinor(getPlanPriceMinor(tier, cycle))}</s>
                          )}
                          <p className="font-bold text-foreground">{formatMinor(getDiscountedPlanPriceMinor(tier, cycle, referralDiscountBps))}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {referralDiscountBps > 0 ? "İlk yıl %10 indirim · KDV dahil" : cycle === "monthly" ? "/ay · KDV dahil" : "/yıl · KDV dahil"}
                          </p>
                        </div>
                      </section>
                      {(offerableAddonKeys.length > 0 || maxBranchSlots > 0) && (
                        <section aria-labelledby="purchase-addons-heading" className="space-y-2">
                          <div>
                            <h3 id="purchase-addons-heading" className="text-sm font-semibold text-foreground">
                              {ADDON_SELECT_HEADING}
                            </h3>
                            <p id="purchase-addons-description" className="mt-0.5 text-xs leading-5 text-muted-foreground">
                              {ADDON_SELECT_DESCRIPTION}
                            </p>
                          </div>
                          <AddonSelect
                            aria-labelledby="purchase-addons-heading"
                            aria-describedby="purchase-addons-description"
                            keys={offerableAddonKeys}
                            value={selectedAddons}
                            onChange={setSelectedAddons}
                            cycle={cycle}
                            trialOpenKeys={trialOpenAddonKeys}
                          />
                          <BranchSlotSelect
                            value={selectedBranchSlots}
                            max={maxBranchSlots}
                            onChange={setSelectedBranchSlots}
                            cycle={cycle}
                          />
                        </section>
                      )}
                      <OrderSummaryLines
                        addonLines={orderAddonLines}
                        cycle={cycle}
                        packageLabel={pkg.name}
                        packageAmountMinor={getDiscountedPlanPriceMinor(tier, cycle, referralDiscountBps)}
                        totalLabel="Ödenecek (KDV dahil)"
                        className="rounded-xl border bg-card p-4"
                      />
                      {offerableAddonKeys.length === 0 && maxBranchSlots === 0 && (
                        <p className="text-xs leading-5 text-muted-foreground">
                          Ek özellikler pakete dahil değildir. {ADDON_CATALOG.filter((addon) => addon.purchasable).map((addon) => addon.name).join(" ve ")}, Ayarlar → Paketler’den satın alınır; diğerleri için bizimle iletişime geçin.
                        </p>
                      )}
                      {excessSeatCount > 0 && seatUsage && (
                        <Alert variant="warning">
                          <AlertTriangle />
                          <AlertDescription>
                            Bu paket toplam {targetSeatLimit} koltuk destekliyor. Etkinleştirmede{" "}
                            {excessSeatCount} fazla kullanıcı veya davet devre dışı bırakılacak; en eski owner ve
                            ardından en eski kullanıcılar korunacak. Kayıt geçmişleri silinmeyecek.
                          </AlertDescription>
                        </Alert>
                      )}
                      <div className="flex justify-end pt-2">
                        <Button variant="foreground"
                          type="button"
                          size="lg"
                          onClick={() => next([])}
                        >
                          Devam <ChevronRight className="size-4" />
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Step 1: invoice info */}
                  {step === 1 && (
                    <div className="space-y-1">
                      <h2 className="mb-3 text-lg font-bold text-foreground">Fatura bilgisi</h2>
                      <Field label="Fatura ünvanı" error={fieldError(formState, "invoiceTitle")}>
                        <Input {...register("invoiceTitle")} />
                      </Field>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Vergi / TC no" error={fieldError(formState, "taxNumber")}>
                          <Input {...register("taxNumber")} />
                        </Field>
                        <Field label="Vergi dairesi (ops.)" error={fieldError(formState, "taxOffice")}>
                          <Input {...register("taxOffice")} />
                        </Field>
                      </div>
                      <div className="flex justify-between pt-3">
                        <Button type="button" variant="outline" size="lg" onClick={() => setStep(0)}>
                          <ChevronLeft className="size-4" /> Geri
                        </Button>
                        <Button variant="foreground"
                          type="button"
                          size="lg"
                          onClick={() => next(["invoiceTitle", "taxNumber"])}
                        >
                          Devam <ChevronRight className="size-4" />
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Step 2: summary + payment method */}
                  {step === 2 && (
                    <div className="space-y-4">
                      <h2 className="text-lg font-bold text-foreground">Özet</h2>
                      <OrderSummaryLines
                        addonLines={orderAddonLines}
                        cycle={cycle}
                        packageLabel={pkg.name}
                        packageAmountMinor={getDiscountedPlanPriceMinor(tier, cycle, referralDiscountBps)}
                        totalLabel="Kredi öncesi tutar"
                        className="rounded-xl border bg-card p-4"
                      />

                      {/* Ödeme yöntemi seçimi — kart görünümlü iki seçenek */}
                      <div>
                        <Label className="text-xs">Ödeme yöntemi</Label>
                        <ToggleGroup
                          type="single"
                          variant="outline"
                          size="control"
                          value={method}
                          onValueChange={(value) => { if (value) setMethod(value as PayMethod) }}
                          aria-label="Ödeme yöntemi"
                          className="mt-1.5 grid w-full gap-2 sm:grid-cols-2"
                        >
                          {(
                            [
                              { value: "card", label: "Kredi/Banka Kartı", icon: CreditCard },
                              { value: "havale", label: "Havale/EFT", icon: Landmark },
                            ] as const
                          ).map((opt) => {
                            const Icon = opt.icon
                            return (
                              <ToggleGroupItem key={opt.value} value={opt.value} className="justify-start gap-2">
                                <Icon className="size-4 shrink-0 text-primary" />
                                {opt.label}
                              </ToggleGroupItem>
                            )
                          })}
                        </ToggleGroup>
                      </div>

                      <p className="text-sm text-muted-foreground">
                        {method === "card"
                          ? "Onayladığınızda 3D Secure ödeme adımına geçersiniz. Ödeme onaylanınca paketiniz hemen güncellenir."
                          : "Onayladığınızda size havale/EFT talimatı ve referans kodu verilir. Ödeme ekibimizce teyit edilince paketiniz güncellenir."}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Yükseltmede mevcut paketinizin kalan gün kredisi düşülür; kesin tutar onay ekranında
                        görünür.
                      </p>
                      {excessSeatCount > 0 && (
                        <Alert variant="warning">
                          <AlertTriangle />
                          <AlertDescription>
                            Onaydan sonra koltuk limiti otomatik uygulanacak. Fazla hesaplar ve bağlı teknisyenler
                            pasifleştirilecek, fazla bekleyen davetler iptal edilecek.
                          </AlertDescription>
                        </Alert>
                      )}
                      <div className="flex justify-between pt-1">
                        <Button type="button" variant="outline" size="lg" onClick={() => setStep(1)}>
                          <ChevronLeft className="size-4" /> Geri
                        </Button>
                        <Button variant="foreground"
                          type="button"
                          size="lg"
                          disabled={loading}
                          onClick={submit}
                        >
                          {loading ? (
                            <>
                              <BrandSpinner size={20} /> Gönderiliyor…
                            </>
                          ) : method === "card" ? (
                            "Ödemeye geç"
                          ) : (
                            "Siparişi oluştur"
                          )}
                        </Button>
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
              </Form>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function DonePanel({
  done,
  havale,
  withAddons = false,
  planLocked = false,
}: {
  done: { reference: string; amountMinor: number }
  havale: HavaleInfo
  withAddons?: boolean
  planLocked?: boolean
}) {
  return (
    <div className="space-y-4 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary/10">
        <CheckCircle2 className="size-7 text-primary" />
      </div>
      <div>
        <h2 className="text-lg font-bold text-foreground">Hesabınız hazır</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {withAddons
            ? "Havale teyidinden sonra paketiniz ve ek özellikleriniz aktifleşecek."
            : "Havale teyidinden sonra paketiniz aktifleşecek."}
        </p>
      </div>
      <div className="space-y-1.5 rounded-lg border bg-muted/40 p-4 text-left text-sm">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <Landmark className="size-4 text-primary" /> Havale / EFT ile ödeme
        </div>
        <p className="text-muted-foreground">
          Tutar: <span className="font-semibold text-foreground">{formatMinor(done.amountMinor)}</span>
        </p>
        <p className="text-muted-foreground">
          Alıcı: <span className="text-foreground">{havale.accountTitle}</span>
        </p>
        <p className="text-muted-foreground">
          IBAN: <span className="font-mono text-foreground">{havale.iban}</span>
        </p>
        <p className="text-muted-foreground">
          Banka: <span className="text-foreground">{havale.bank}</span>
        </p>
        <p className="text-muted-foreground">
          Açıklama:{" "}
          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
            {done.reference} <Copy className="size-3" />
          </span>
        </p>
        <p className="pt-1 text-xs text-muted-foreground">
          Lütfen açıklama kısmına <span className="font-semibold">{done.reference}</span> referansını yazın.
        </p>
      </div>
      {planLocked ? (
        // Kilitli plan /settings/billing'e gidemez: (app) layout oturumu kapatır (#1325).
        // Yenileme /checkout'ta kalır ve kilitli bekleyen sipariş kartını çizer.
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Havaleniz onaylandığında erişiminiz açılır.</p>
          <Button variant="foreground" size="lg" className="w-full" onClick={() => window.location.reload()}>
            Bekleyen ödememi gör
          </Button>
        </div>
      ) : (
        <Link href="/settings/billing" className="inline-block text-sm text-primary hover:underline">
          Paket sayfasına dön
        </Link>
      )}
    </div>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      {label && <Label className="text-xs">{label}</Label>}
      {children}
      {/* Sabit yükseklikli validation slotu — mesaj gelince/gidince layout kaymaz */}
      <p className="min-h-[16px] text-xs leading-4 text-destructive-strong">{error ?? ""}</p>
    </div>
  )
}

function planLabelFor(tier: PlanTier, cycle: Cycle, withAddons = false): string {
  const pkg = getPlanPackage(tier)
  const cycleLabel = cycle === "yearly" ? "Yıllık" : "Aylık"
  if (!pkg) return cycleLabel
  return withAddons ? `${pkg.name} + ek özellikler · ${cycleLabel}` : `${pkg.name} · ${cycleLabel}`
}

function fieldError(
  formState: { errors: Record<string, { message?: string } | undefined> },
  name: string,
): string | undefined {
  return formState.errors?.[name]?.message
}
