"use client"

import { useId, useState } from "react"
import { PriceRoll } from "./price-roll"
import { BillingCycleToggle } from "./billing-cycle-toggle"
import Link from "next/link"
import { ArrowUpRight, Check, CircleCheck, Hexagon, MessageCircle, Minus, Pencil, PlusCircle } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  ADDON_CATALOG,
  PHOTO_UPLOAD_POLICY,
  PLAN_COMPARISON,
  SERVICE_PACKAGE,
  getPlanPackage,
  isAddonLive,
  type AddonCatalogItem,
  type PlanComparisonValue,
} from "@/lib/plans-catalog"
import { DEFAULT_ADDON_ROW_VIEWS, type AddonRowState, type AddonRowView, type AddonRowViews } from "@/lib/billing/addon-row-state"
import { ADDON_SECTION_ID, PLAN_SECTION_ID, addonRowId } from "@/lib/billing/addon-purchase"
import { PLAN_BLOCKED_CAPTION, planActionState } from "@/lib/billing/plan-change"
import { cn } from "@/lib/utils"
import { branchRowActions, branchSlotCountLabel } from "@/lib/billing/branch-slots"
import { formatAddonMinor, isAddonOrderKey, type AddonOrderKey } from "@/lib/billing/addon-pricing"
import type { AddonLandingNotice } from "@/lib/billing/addon-landing"
import { FEATURE_CATALOG, addonContactMessage } from "@/lib/feature-catalog"
import { PLAN_SEATS, TRIAL_INCLUDES_ADDONS, type PlanTier, type SalePlanTier } from "@/lib/plan"
import { trackMarketingEvent } from "@/lib/marketing-analytics"
import { getSupportWhatsAppUrl } from "@/lib/support-whatsapp"
import { getDiscountedPlanPriceMinor } from "@/lib/billing/referral-discount"
import type { AddonCancelState, SelfCancellableAddonKey } from "@/lib/billing/addon-cancellation"
import { AddonCancelRowAction, addonCancelBadge, addonCancelCaption, hasAddonCancelAction } from "@/components/billing/addon-cancel-dialog"
import { formatTrLongDate } from "@/lib/format-date"

type BillingCycle = "monthly" | "yearly"

const PACKAGE = SERVICE_PACKAGE

function planBillingCaption(cycle: BillingCycle): string {
  return `Atölye başına · ${cycle === "yearly" ? "yıllık" : "aylık"} faturalandırılır`
}

function ComparisonValue({ value, minimal = false }: { value: PlanComparisonValue; minimal?: boolean }) {
  if (minimal && (value.state === "included" || value.state === "unavailable")) {
    return (
      <span className="inline-flex items-center justify-center">
        {value.state === "included"
          ? <Check className="size-3.5 text-muted-foreground" strokeWidth={2.25} aria-hidden="true" />
          : <Minus className="size-3.5 text-muted-foreground" strokeWidth={2.25} aria-hidden="true" />}
        <span className="sr-only">{value.label}</span>
      </span>
    )
  }
  if (value.state === "coming-soon") {
    return <Badge variant="secondary">Yakında</Badge>
  }
  if (value.state === "unavailable") {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <Minus className="size-4" aria-hidden="true" /> {value.label}
      </span>
    )
  }
  if (value.state === "included") {
    return (
      <span className="inline-flex items-center gap-1.5">
        <CircleCheck className="size-4 text-primary" aria-hidden="true" /> {value.label}
      </span>
    )
  }
  return <span>{value.label}</span>
}

/** "Pakete dahil olanlar" — semantik tablo (masaüstü + ayarlar). */
function IncludedTable({ label = "Pakete dahil olanlar" }: { label?: string }) {
  return (
    <Table aria-label={label} className="table-fixed">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="w-[62%] px-4 text-xs font-medium text-muted-foreground">Özellik ve limit</TableHead>
          <TableHead scope="col" className="px-4 text-center text-xs font-medium text-muted-foreground">{PACKAGE.name}</TableHead>
        </TableRow>
      </TableHeader>
      {PLAN_COMPARISON.map((category) => (
        <TableBody key={category.key}>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="rowgroup" colSpan={2} className="h-auto bg-muted/40 px-4 pb-1 pt-4 text-sm font-semibold leading-5 text-foreground">
              {category.label}
            </TableHead>
          </TableRow>
          {category.rows.map((row) => (
            <TableRow key={row.key} className="hover:bg-transparent">
              <TableHead scope="row" className="h-auto px-4 py-2 text-sm font-medium leading-5 whitespace-normal text-foreground">
                {row.label}
                {row.description && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{row.description}</span>}
              </TableHead>
              <TableCell className="px-4 py-2 text-center text-sm whitespace-normal text-foreground">
                <ComparisonValue value={row.values[PACKAGE.tier]} minimal />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      ))}
    </Table>
  )
}

type AddonRowBadge = { label: string; variant: "secondary" | "outline"; className?: string }

const ADDON_STATE_BADGE: Record<AddonRowState, AddonRowBadge> = {
  active: { label: "Etkin", variant: "secondary", className: "bg-success/10 text-success-strong" },
  trial: { label: "Denemede açık", variant: "secondary", className: "bg-primary/10 text-primary-strong" },
  partial: { label: "Kısmen etkin", variant: "outline" },
  locked: { label: "Ek özellik", variant: "secondary" },
  purchasable: { label: "Ek özellik", variant: "secondary" },
  needsPackage: { label: "Ek özellik", variant: "secondary" },
  notAccount: { label: "Ek özellik", variant: "secondary" },
  contact: { label: "Ek özellik", variant: "secondary" },
  comingSoon: { label: "Yakında", variant: "secondary" },
}

/**
 * Fiyatsız (canlı olmayan) satır her yüzeyde "Yakında" kalır. Canlı ek
 * özelliklerin fiyatı herkese açık /fiyatlar'da da görünür (#1054); satın alma
 * düğmesi yalnız ayarlarda (`renderAction`) çıkar.
 */
function addonBadge(addon: AddonCatalogItem, view: AddonRowView) {
  return view.state === "locked" && addon.monthlyPrice === null
    ? ADDON_STATE_BADGE.comingSoon
    : ADDON_STATE_BADGE[view.state]
}

function AddonPrice({ addon }: { addon: AddonCatalogItem }) {
  if (!isAddonLive(addon) || addon.monthlyPrice === null) return null
  return (
    <>
      <p className="mt-1 text-xs font-medium leading-5 text-foreground">
        {formatAddonMinor(addon.monthlyPrice * 100)}/ay · KDV dahil
        {addon.yearlyPrice !== null && (
          <span className="font-normal text-muted-foreground-strong"> · {formatAddonMinor(addon.yearlyPrice * 100)}/yıl</span>
        )}
      </p>
      {addon.includedUsage && <p className="text-xs leading-5 text-muted-foreground">{addon.includedUsage}</p>}
    </>
  )
}

/** Satırın altında, eylem düğmesi olmayan durumların açıklaması. */
function addonStateNote(view: AddonRowView, canPurchase: boolean, maxReached: boolean): string | null {
  // Açık ama ek hak alınabilen kalem (çoklu şube): not `addUnits` durumundan gelir (#1087).
  const state = view.state === "active" && view.addUnits ? view.addUnits : view.state
  switch (state) {
    case "purchasable":
      if (!canPurchase) return "Satın alma için yöneticinizle görüşün."
      return maxReached ? "En fazla 20 ek şube hakkı alınabilir." : null
    case "notAccount": return null
    case "needsPackage": return "Ek özellik için önce paketi satın alın."
    default: return null
  }
}

export type BranchSlotsView = {
  used: number
  limit: number
  paid: number
  granted: number
  maxPurchasable: number
  /** Dönem sonunda kapanacak ücretli hak (#1122); `limit` bunu zaten düşmüş sayar. */
  pendingCancel?: number
  /** Bekleyen iptalin kapanış tarihi. */
  pendingCancelAt?: Date | string | null
}

function branchSlotCaption(slots: BranchSlotsView | undefined): string[] | undefined {
  if (!slots) return undefined
  const pending = slots.pendingCancel ?? 0
  const lines = [branchSlotCountLabel({ used: slots.used, limit: slots.limit, pendingCancel: pending })]
  if (slots.paid > 0 || slots.granted > 0) lines.push(`${slots.paid} ücretli · ${slots.granted} tanımlı (ücretsiz)`)
  if (slots.granted > 0) lines.push("Tanımlı haklar yenilemede ücretlendirilmez.")
  if (pending > 0) {
    const when = slots.pendingCancelAt ? `${formatTrLongDate(slots.pendingCancelAt)} tarihinde` : "dönem sonunda"
    lines.push(`${pending} ücretli hak ${when} kapanacak; yenilemede ücretlendirilmez.`)
  }
  return lines
}

function AddonRow({
  addon,
  view,
  action,
  presentation,
  canPurchase,
  caption,
  badgeOverride,
  maxReached = false,
}: {
  addon: AddonCatalogItem
  view: AddonRowView
  action?: React.ReactNode
  presentation: "public" | "settings"
  canPurchase: boolean
  /** Satır başlığının altında ek bilgi satırları (ör. kullanılan şube hakkı). */
  caption?: readonly string[]
  /** Durum rozetinin yerine geçen rozet (ör. "İptal edilecek", #1052). */
  badgeOverride?: AddonRowBadge
  maxReached?: boolean
}) {
  const isSettings = presentation === "settings"
  const badge = badgeOverride ?? addonBadge(addon, view)
  const note = isSettings ? addonStateNote(view, canPurchase, maxReached) : null
  const closed = addon.features.filter((f) => !view.openFeatures.includes(f))
  // İki düğmeli satır (ek şube) telefonda eylemleri metnin ALTINA alır; metin tam genişlik kalır (#1122).
  const stackActions = addon.unit === "extraBranch"
  return (
    <li
      id={isSettings && isAddonOrderKey(addon.key) ? addonRowId(addon.key) : undefined}
      tabIndex={isSettings && isAddonOrderKey(addon.key) ? -1 : undefined}
      className={cn(
        "flex items-start gap-3 px-4 py-3",
        isSettings && "scroll-mt-[calc(var(--app-sticky-top,58px)+1rem)] outline-none",
        stackActions && "flex-wrap sm:flex-nowrap",
      )}
    >
      <PlusCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className={cn("min-w-0 flex-1", stackActions && "max-sm:min-w-[calc(100%-1.75rem)]")}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-medium text-foreground">{addon.name}</span>
          <Badge variant={badge.variant} className={badge.className}>{badge.label}</Badge>
        </div>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{addon.description}</p>
        <AddonPrice addon={addon} />
        {isSettings && caption?.map((line) => (
          <p key={line} className="mt-0.5 text-xs leading-5 text-muted-foreground">{line}</p>
        ))}
        {note && <p className="mt-1 text-xs font-medium leading-5 text-foreground">{note}</p>}
        {view.state === "partial" && (
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            Açık: {view.openFeatures.map((f) => FEATURE_CATALOG[f].name).join(", ")} · Kapalı: {closed.map((f) => FEATURE_CATALOG[f].name).join(", ")}
          </p>
        )}
      </div>
      {action && (
        <div className={cn("shrink-0 self-start", stackActions && "max-sm:w-full max-sm:pl-7")}>{action}</div>
      )}
    </li>
  )
}

/** Pakete dahil OLMAYAN, aylık ücretle eklenen özellikler (#829). */
function AddonList({
  headingId,
  views = DEFAULT_ADDON_ROW_VIEWS,
  renderAction,
  presentation = "public",
  canPurchase = false,
  notice,
  branchSlots,
  addonCaption,
  badgeFor,
}: {
  headingId: string
  presentation?: "public" | "settings"
  canPurchase?: boolean
  /** `?addon=` ile gelindi ama pencere açılmadı: neden ve çıkış yolu. */
  notice?: AddonLandingNotice
  views?: AddonRowViews
  /** Şube hakkı durumu: çoklu şube satırının açıklaması ve tavan bilgisi. */
  branchSlots?: BranchSlotsView
  /** Satır eylemi yuvası (ör. satın al); yoksa satır eylemsiz kalır. */
  renderAction?: (addon: AddonCatalogItem, view: AddonRowView) => React.ReactNode
  /** Satırın ek açıklaması (ör. dönem sonu iptal tarihi, #1052). */
  addonCaption?: (addon: AddonCatalogItem) => readonly string[] | undefined
  /** Satırın durum rozetini değiştirir (ör. iptali bekleyen ek özellik, #1052). */
  badgeFor?: (addon: AddonCatalogItem) => AddonRowBadge | undefined
}) {
  const hasTrialRow = Object.values(views).some((view) => view.state === "trial")
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="space-y-1">
        <h3 id={headingId} className="scroll-mt-[calc(var(--app-sticky-top,58px)+1rem)] text-sm font-semibold text-foreground">Pakete dahil olmayan ek özellikler</h3>
        <p className="text-xs leading-5 text-muted-foreground">
          {presentation === "public"
            ? "Servis Paketi’nin üzerine aylık ücretle eklenir; uygulama içinden alınır."
            : hasTrialRow
            ? "“Denemede açık” işaretli olanları deneme süresince kullanabilirsiniz; ek şube hakkı denemede açık değildir. Deneme bitince yalnız “Etkin” olanlar açık kalır."
            : "Servis Paketi’nin üzerine aylık ücretle eklenir; hesabınızdaki tüm şubelerde geçerlidir."}
        </p>
      </div>
      {notice && (
        <Alert variant="warning">
          <AlertDescription className="space-y-2">
            <span className="block">{notice.message}</span>
            {notice.reason === "needsPackage" && (
              <Button asChild variant="outline">
                <Link href={`#${PLAN_SECTION_ID}`}>Paketi görüntüle</Link>
              </Button>
            )}
            {notice.rowKey && (
              <Button asChild variant="outline">
                <Link href={`#${addonRowId(notice.rowKey)}`}>
                  “{ADDON_CATALOG.find((a) => a.key === notice.rowKey)?.name ?? "Ek özellik"}” satırına git
                </Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <ul className="divide-y rounded-xl bg-card shadow-[inset_0_0_0_1px_var(--border)]">
        {ADDON_CATALOG.map((addon) => (
          <AddonRow
            key={addon.key}
            addon={addon}
            view={views[addon.key]}
            action={renderAction?.(addon, views[addon.key])}
            presentation={presentation}
            canPurchase={canPurchase}
            caption={addon.unit === "extraBranch" && views[addon.key].state === "active" ? branchSlotCaption(branchSlots) : addonCaption?.(addon)}
            badgeOverride={badgeFor?.(addon)}
            maxReached={addon.unit === "extraBranch" && branchSlots?.maxPurchasable === 0}
          />
        ))}
      </ul>
    </section>
  )
}

function PlanAction({
  billing,
  checkoutBasePath,
  ownedTier,
  currentPeriodEnd,
  hasPendingOrder,
  canPurchase,
  planManageable = true,
  onSelectPlan,
}: {
  billing: BillingCycle
  checkoutBasePath: string
  ownedTier: PlanTier | null
  currentPeriodEnd?: Date | string | null
  hasPendingOrder: boolean
  canPurchase: boolean
  planManageable?: boolean
  onSelectPlan?: (tier: SalePlanTier, cycle: BillingCycle) => void
}) {
  const blockedCaptionId = useId()
  if (!planManageable) return null
  // Sunucunun reddedeceği satın almayı da (açık dönemde alt paket) "Mevcut paket" sayar (#1193).
  const actionState = planActionState({ ownedTier, currentPeriodEnd, packageTier: PACKAGE.tier })
  const isOwned = actionState === "owned"
  const isRegistration = checkoutBasePath.startsWith("/register")

  if (!canPurchase) {
    return (
      <p className="text-xs leading-5 text-muted-foreground">
        Paket değişikliği için yöneticinizle görüşün.
      </p>
    )
  }
  if (hasPendingOrder) {
    return (
      <Button type="button" disabled variant="outline" className="w-full">
        Bekleyen talebiniz var
      </Button>
    )
  }

  // Yenileme ve dönem değişikliği "Paketi yönet" üzerinden yapılır; tek yol kalsın.
  if (isOwned) {
    return (
      <Button type="button" disabled variant="secondary" className="w-full">
        Mevcut paket
      </Button>
    )
  }
  if (actionState === "blocked") {
    return (
      <div className="space-y-1.5">
        <Button type="button" disabled variant="secondary" className="w-full" aria-describedby={blockedCaptionId}>
          Dönem sonunda alınabilir
        </Button>
        <p id={blockedCaptionId} className="text-xs leading-5 text-muted-foreground">{PLAN_BLOCKED_CAPTION}</p>
      </div>
    )
  }

  const label = isRegistration ? "Ücretsiz dene" : "Paketi satın al"
  const trackSelection = () => trackMarketingEvent("purchase_started", {
    plan_tier: PACKAGE.tier,
    billing_cycle: billing,
    cta_location: "pricing_card",
  })
  if (onSelectPlan) {
    return (
      <Button
        type="button"
        variant="foreground"
        className="w-full"
        onClick={() => { trackSelection(); onSelectPlan(PACKAGE.tier, billing) }}
      >
        {label}
      </Button>
    )
  }
  return (
    <Button asChild variant="navy" className="w-full">
      <Link href={`${checkoutBasePath}?tier=${PACKAGE.tier}&cycle=${billing}`} onClick={trackSelection}>
        {label}
      </Link>
    </Button>
  )
}

export function PlanPackages({
  presentation = "public",
  ownedTier = null,
  currentPeriodEnd = null,
  workshopName,
  checkoutBasePath = "/checkout",
  hasPendingOrder = false,
  canPurchase = true,
  planManageable = true,
  onSelectPlan,
  onManagePlan,
  onRequestCycleChange,
  settingsChrome = true,
  currentCycle = null,
  isTrialing = false,
  trialDaysLeft = null,
  referralDiscountBps = 0,
  addonViews,
  onPurchaseAddon,
  addonNotice,
  branchSlots,
  addonCancel,
  onCancelAddon,
  onCancelBranchSlots,
}: {
  /** `public` = /fiyatlar marketing layout. `settings` = compact in-app layout. */
  presentation?: "public" | "settings"
  /** Persisted, active (paid) tier — `null` during a trial. */
  ownedTier?: PlanTier | null
  /** Ödenmiş dönemin sonu; açık dönemde sunucunun reddedeceği paket satın alma gösterilmez (#1193). */
  currentPeriodEnd?: Date | string | null
  workshopName?: string
  checkoutBasePath?: string
  /** A pending-payment order already exists — block new requests until it's confirmed/cancelled. */
  hasPendingOrder?: boolean
  /** Billing viewers without billing.manage can compare, but cannot start checkout. */
  canPurchase?: boolean
  /** Şubede paket/dönem yönetimi yok (#1097): "Paketi yönet" ve dönem geçişi gizlenir. */
  planManageable?: boolean
  onSelectPlan?: (tier: SalePlanTier, cycle: BillingCycle) => void
  onManagePlan?: () => void
  /** “Aylığa geç” / “Yıllığa geç” opens the manage-plan dialog on that cycle. */
  onRequestCycleChange?: (cycle: BillingCycle) => void
  /** Settings page heading and current-plan card. */
  settingsChrome?: boolean
  currentCycle?: BillingCycle | null
  isTrialing?: boolean
  trialDaysLeft?: number | null
  referralDiscountBps?: number
  /** Ek özellik satırlarının durumu — yalnız `settings` görünümünde kullanılır. */
  addonViews?: AddonRowViews
  /** "Satın al" tıklanınca satın alma penceresini açar; yoksa satır eylemsiz kalır. */
  onPurchaseAddon?: (key: AddonOrderKey) => void
  /** Ek özellik bölümünün üstünde gösterilen açıklama (bkz. `resolveAddonLanding`). */
  addonNotice?: AddonLandingNotice
  /** Şube hakkı durumu (yalnız `settings`): "Kullanılan x / y" ve "Şube hakkı ekle" tavanı. */
  branchSlots?: BranchSlotsView
  /** Dönem sonu iptal durumu (yalnız `settings`, #1052). */
  addonCancel?: AddonCancelState
  /** "Dönem sonunda iptal et" tıklanınca onay penceresini açar. */
  onCancelAddon?: (key: SelfCancellableAddonKey) => void
  /** "Şube hakkını iptal et" tıklanınca ek şube hakkı iptal penceresini açar (#1122). */
  onCancelBranchSlots?: () => void
}) {
  const isPublic = presentation === "public"
  const [billing, setBilling] = useState<BillingCycle>(currentCycle ?? (isPublic ? "monthly" : "yearly"))
  const supportHref = getSupportWhatsAppUrl(`Merhaba, BakımX Servis Paketi hakkında bilgi almak istiyorum.${workshopName ? ` (${workshopName})` : ""}`)

  if (!isPublic) {
    const currentPkg = isTrialing ? PACKAGE : ownedTier ? getPlanPackage(ownedTier) : undefined
    const stripCycle = currentCycle ?? "yearly"
    // Denemede seçilmiş bir dönem yoktur; dönem ifadesi ve geçiş eylemi yalnız
    // dönemi belli ücretli aboneliklerde gösterilir.
    const hasCommittedCycle = !isTrialing && currentCycle !== null
    // #1406: dönemi süren eski paket Servis Paketi dönemine geçemez; dönem geçişi gizlenir.
    const periodLocked = planActionState({ ownedTier, currentPeriodEnd, packageTier: PACKAGE.tier }) === "blocked"
    // Dönem belli değilken aylık liste fiyatı gösterilir (landing / fiyatlar ile aynı).
    const stripPriceCycle: BillingCycle = hasCommittedCycle ? stripCycle : "monthly"
    const monthlyEquivalent = (tier: PlanTier, cycle: BillingCycle) => {
      const discounted = getDiscountedPlanPriceMinor(tier, cycle, referralDiscountBps) / 100
      return cycle === "monthly" ? discounted : Math.round(discounted / 12)
    }
    const packageAmount = monthlyEquivalent(PACKAGE.tier, billing)
    return (
      <section aria-label="Servis Paketi" className="min-w-0 space-y-4">
        {settingsChrome && (
          <>
            <div className="space-y-1">
              <h2 className="text-2xl font-semibold tracking-[-0.4px] text-foreground">Paket ve ek özellikler</h2>
              <p className="text-sm leading-5 text-muted-foreground">
                Servis yönetimi için gereken her şey tek pakette. Sorunuz varsa{" "}
                <a href={supportHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-foreground underline underline-offset-2">
                  bize yazın
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
                .
              </p>
            </div>

            {currentPkg && (
              <div className="rounded-xl bg-card px-3 py-3 shadow-[inset_0_0_0_1px_var(--border)]">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 text-xs font-medium text-muted-foreground">Mevcut</span>
                  {isTrialing && trialDaysLeft != null && (
                    <span className="text-xs font-medium text-muted-foreground">{trialDaysLeft} iş günü deneme</span>
                  )}
                </div>
                <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-primary">
                      <Hexagon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-lg font-semibold leading-6 tracking-[-0.2px] text-foreground">{currentPkg.name}</p>
                        {isTrialing && (
                          <span className="inline-flex h-5 items-center rounded-md bg-primary/10 px-1.5 text-xs font-medium text-primary-strong">
                            {TRIAL_INCLUDES_ADDONS ? "Deneme · ek özellikler dahil" : "Deneme"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium leading-4 text-muted-foreground">
                        ₺{monthlyEquivalent(currentPkg.tier, stripPriceCycle).toLocaleString("tr-TR")} / ay
                        {hasCommittedCycle && (stripCycle === "yearly" ? " · yıllık faturalandırılır" : " · aylık faturalandırılır")}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
                    {planManageable && onManagePlan && (
                      <Button type="button" variant="outline" className="shrink-0" onClick={onManagePlan}>
                        <Pencil className="size-4" aria-hidden="true" />
                        Paketi yönet
                      </Button>
                    )}
                    {planManageable && hasCommittedCycle && !periodLocked && (
                      <Button
                        type="button"
                        variant="tint-ghost"
                        className="shrink-0"
                        onClick={() => {
                          const next = stripCycle === "yearly" ? "monthly" : "yearly"
                          if (onRequestCycleChange) onRequestCycleChange(next)
                          else setBilling(next)
                        }}
                      >
                        {stripCycle === "yearly" ? "Aylığa geç" : "Yıllığa geç"}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <div id={PLAN_SECTION_ID} className="scroll-mt-[calc(var(--app-sticky-top,58px)+1rem)] rounded-xl bg-card p-4 shadow-[inset_0_0_0_1px_var(--border)]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-5 text-foreground">{PACKAGE.name}</p>
                  <p className="mt-0.5 text-xs leading-4 text-muted-foreground">{PACKAGE.tagline}</p>
                </div>
                <BillingCycleToggle value={billing} onChange={setBilling} yearlyHint="%17" yearlyHintSrSuffix=" indirim" />
              </div>
              <p className="mt-3 text-[24px] font-semibold leading-7 tracking-[-0.48px] text-foreground">
                ₺{packageAmount.toLocaleString("tr-TR")}
                <span className="ml-0.5 text-xs font-medium leading-4 tracking-normal text-muted-foreground">/ay</span>
              </p>
              <p className="mt-1 text-xs font-medium leading-4 text-muted-foreground">
                {planBillingCaption(billing)} · KDV dahil
                {referralDiscountBps > 0 && <> · İlk yıl %10 indirim</>}
              </p>
              <div className="mt-4 empty:hidden">
                <PlanAction
                  billing={billing}
                  checkoutBasePath={checkoutBasePath}
                  ownedTier={ownedTier}
                  currentPeriodEnd={currentPeriodEnd}
                  hasPendingOrder={hasPendingOrder}
                  canPurchase={canPurchase}
                  planManageable={planManageable}
                  onSelectPlan={onSelectPlan}
                />
              </div>
            </div>
            <AddonList
              headingId={ADDON_SECTION_ID}
              presentation="settings"
              canPurchase={canPurchase}
              notice={addonNotice}
              views={addonViews}
              branchSlots={
                branchSlots && { ...branchSlots, pendingCancelAt: addonCancel?.branchSlots.pending?.effectiveAt ?? null }
              }
              addonCaption={(addon) => addonCancelCaption(addonCancel, addon.key)}
              badgeFor={(addon) => addonCancelBadge(addonCancel, addon.key)}
              renderAction={(addon, view) => {
                if (hasAddonCancelAction(addonCancel, addon.key, canPurchase && !!onCancelAddon)) {
                  return <AddonCancelRowAction addonKey={addon.key} state={addonCancel} canManage={canPurchase} onCancel={onCancelAddon} />
                }
                if (!canPurchase) return null
                if (addon.unit === "extraBranch" && isAddonOrderKey(addon.key)) {
                  // Bekleyen iptal varken yeni hak alınmaz; önce iptal geri alınır (#1122).
                  const actions = branchRowActions({
                    rowActive: view.state === "active",
                    addUnitsPurchasable: view.addUnits === "purchasable",
                    canPurchaseHandler: !!onPurchaseAddon,
                    canCancelHandler: !!onCancelBranchSlots,
                    maxPurchasable: branchSlots?.maxPurchasable ?? 1,
                    cancellable: addonCancel?.branchSlots.cancellable ?? 0,
                    hasPendingCancel: !!addonCancel?.branchSlots.pending,
                  })
                  if (actions.add || actions.cancel) {
                    const key = addon.key
                    return (
                      <div className="flex flex-col items-stretch gap-2">
                        {actions.add && onPurchaseAddon && (
                          <Button type="button" variant="outline" onClick={() => onPurchaseAddon(key)}>
                            Ek şube hakkı ekle
                            <span className="sr-only"> {addon.name}</span>
                          </Button>
                        )}
                        {actions.cancel && (
                          <Button type="button" variant="outline" onClick={onCancelBranchSlots}>
                            Şube hakkını iptal et
                          </Button>
                        )}
                      </div>
                    )
                  }
                  if (view.state === "active") return null
                }
                if (view.state === "purchasable" && isAddonOrderKey(addon.key) && onPurchaseAddon) {
                  const key = addon.key
                  return (
                    <Button type="button" variant="foreground" onClick={() => onPurchaseAddon(key)}>
                      Satın al
                      <span className="sr-only"> {addon.name}</span>
                    </Button>
                  )
                }
                if (view.state === "contact") {
                  return (
                    <Button asChild variant="outline">
                      <Link href={getSupportWhatsAppUrl(addonContactMessage(addon.features[0]))} target="_blank" rel="noopener noreferrer">
                        İletişime geçin
                        <span className="sr-only">: {addon.name}, yeni sekmede açılır</span>
                      </Link>
                    </Button>
                  )
                }
                return null
              }}
            />
          </div>
          <div className="min-w-0 overflow-hidden rounded-xl bg-card shadow-[inset_0_0_0_1px_var(--border)]">
            <IncludedTable />
          </div>
        </div>
      </section>
    )
  }

  return (
    <section aria-label="Servis Paketi" className="space-y-5">
      <div className="flex justify-center pt-2">
        <BillingCycleToggle value={billing} onChange={setBilling} yearlyHint="%17" yearlyHintSrSuffix=" indirim" />
      </div>
      <div className="mx-auto grid max-w-4xl gap-6 !mt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card
          role="article"
          aria-labelledby={`paket-${PACKAGE.tier}`}
          className="relative h-full gap-0 rounded-xl border border-border/70 p-6 shadow-sm ring-0"
        >
          <h3 id={`paket-${PACKAGE.tier}`} className="text-xl font-medium tracking-tight">{PACKAGE.name}</h3>
          <div className="mt-7" aria-live="polite" aria-atomic="true">
            <div className="flex min-h-12 flex-wrap items-center gap-3">
              <p className="flex items-baseline text-[40px] font-semibold leading-[48px] tracking-[-0.025em]">
                <span>₺</span>
                <PriceRoll
                  monthly={PACKAGE.monthlyPrice.toLocaleString("tr-TR")}
                  yearly={PACKAGE.yearlyPrice.toLocaleString("tr-TR")}
                  cycle={billing}
                />
              </p>
              {billing === "yearly" && <Badge variant="outline" className="rounded-sm border-border bg-muted font-normal text-foreground">2 ay bedava</Badge>}
            </div>
            <p className="min-h-5 text-xs leading-5 text-muted-foreground">{planBillingCaption(billing)} · KDV dahil</p>
          </div>
          <p className="mt-8 text-sm font-medium leading-5">{PACKAGE.tagline}</p>
          <ul className="mb-8 mt-2.5 space-y-2.5">
            {PACKAGE.highlights.map((highlight) => (
              <li key={highlight} className="flex items-start gap-2 text-sm leading-5 text-muted-foreground">
                <Check className="mt-0.5 size-4 shrink-0 rounded-[5px] bg-muted text-muted-foreground" aria-hidden="true" />
                {highlight}
              </li>
            ))}
            <li className="flex items-start gap-2 text-sm leading-5 text-muted-foreground">
              <Check className="mt-0.5 size-4 shrink-0 rounded-[5px] bg-muted text-muted-foreground" aria-hidden="true" />
              {PACKAGE.seats} kullanıcı dahil
            </li>
          </ul>
          <div className="mt-auto">
            <PlanAction billing={billing} checkoutBasePath={checkoutBasePath} ownedTier={ownedTier} hasPendingOrder={hasPendingOrder} canPurchase={canPurchase} onSelectPlan={onSelectPlan} />
          </div>
        </Card>
        <div className="hidden lg:block">
          <AddonList headingId="fiyat-ek-ozellikler" />
        </div>
      </div>
      <div className="mx-auto max-w-3xl !mt-12 space-y-3 text-center text-xs leading-5 text-muted-foreground">
        <p>Kart bilgisi olmadan 7 iş günü ücretsiz deneme. Yıllık ödemede 2 ay bedava. Tüm fiyatlara KDV dahildir.</p>
        <p>
          Pakette {PLAN_SEATS.pro} kullanıcı vardır; daha fazlası için bizimle iletişime geçin. Deneme otomatik ücretliye
          dönüşmez, paketi kendi onayınızla etkinleştirirsiniz.
        </p>
      </div>
      <div className="pb-6 pt-16 text-center sm:pt-24">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Pakete neler dahil?</h2>
        <p className="mt-3 text-sm text-muted-foreground">Servis yönetimi için gereken özellikler ve kullanım limitleri.</p>
      </div>

      <div className="mx-auto hidden max-w-4xl lg:block">
        <IncludedTable />
      </div>

      <Tabs defaultValue="included" className="lg:hidden">
        <TabsList size="control" className="grid w-full grid-cols-2">
          <TabsTrigger value="included">Pakete dahil</TabsTrigger>
          <TabsTrigger value="addons">Ek özellikler</TabsTrigger>
        </TabsList>
        <TabsContent value="included" className="space-y-4 rounded-xl border bg-card p-4">
          {PLAN_COMPARISON.map((category) => (
            <section key={category.key} aria-labelledby={`mobil-${category.key}`} className="space-y-2">
              <h3 id={`mobil-${category.key}`} className="border-b pb-2 text-sm font-semibold text-foreground">
                {category.label}
              </h3>
              <dl className="divide-y">
                {category.rows.map((row) => (
                  <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2.5">
                    <dt className="min-w-0 text-sm text-foreground">
                      {row.label}
                      {row.description && <span className="mt-0.5 block text-xs text-muted-foreground">{row.description}</span>}
                    </dt>
                    <dd className="text-right text-sm font-medium"><ComparisonValue value={row.values[PACKAGE.tier]} /></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </TabsContent>
        <TabsContent value="addons">
          <AddonList headingId="mobil-ek-ozellikler" />
        </TabsContent>
      </Tabs>

      <div className="mx-auto max-w-4xl rounded-lg border bg-muted/30 p-4 text-xs leading-5 text-muted-foreground">
        <p className="font-medium text-foreground">Fotoğraf yükleme kuralları</p>
        <p>
          Tek seçimde en fazla {PHOTO_UPLOAD_POLICY.maxPerSelection} fotoğraf ve fotoğraf başına en fazla{" "}
          {PHOTO_UPLOAD_POLICY.rawSelectionMb} MB ham dosya seçilebilir. İstemci yaklaşık{" "}
          {PHOTO_UPLOAD_POLICY.compressionTargetMb} MB hedefiyle sıkıştırır; sunucu sınırı{" "}
          {PHOTO_UPLOAD_POLICY.serverLimitMb} MB’dir.
        </p>
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Sorunuz mu var?{" "}
        <a
          href={supportHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-primary hover:underline"
        >
          <MessageCircle className="size-3" aria-hidden="true" /> WhatsApp ile iletişim
        </a>
      </p>
    </section>
  )
}
