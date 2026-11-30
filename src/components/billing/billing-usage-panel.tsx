import Link from "next/link"
import { Camera, ChevronRight, Coins, Info, ScanLine, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { PlanState } from "@/lib/plan"
import { PHOTO_UPLOAD_POLICY } from "@/lib/plans-catalog"
import { summarizeSeatUsage, usagePercent } from "@/lib/billing/usage"
import type { WorkshopQuotaUsage } from "@/lib/rapidapi-quota"
import { ocrFairUseExtraNote, ocrFairUseWarningThreshold, type OcrFairUseSummary } from "@/lib/ocr/fair-use-shared"
import { formatNumber } from "@/lib/format"
import { formatTrLongDate } from "@/lib/format-date"
import { SETTINGS_TAB_REDIRECTS } from "@/lib/settings-nav"

/** Koltuk kartındaki "Üyeleri yönet" hedefi: üye yönetimi ekip sayfasındadır, paket diyaloğunda değil (#1150). */
export const MANAGE_MEMBERS_HREF = SETTINGS_TAB_REDIRECTS.team

type SeatUsage = { activeUsers: number; pendingInvites: number; used: number }

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit}
      aria-valuenow={Math.min(used, limit)} aria-valuetext={`${formatNumber(used)} / ${formatNumber(limit)}`}
      className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-primary" style={{ width: `${usagePercent(used, limit)}%` }} />
    </div>
  )
}

function UsageHeading({ title, description, icon: Icon }: {
  title: string
  description: string
  icon: typeof Users
}) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground"><Icon className="size-4" aria-hidden="true" /></span>
      <h3 className="text-sm font-semibold">{title}</h3>
      <Tooltip>
        <TooltipTrigger asChild><Button type="button" variant="ghost" size="icon-xs" aria-label={`${title} hakkında bilgi`}><Info className="size-3.5" /></Button></TooltipTrigger>
        <TooltipContent side="top">{description}</TooltipContent>
      </Tooltip>
    </div>
  )
}

/**
 * Krediler hücresinin bilgi metni. Şubede paket ana şubeden yönetildiği için
 * "yöneticinizle görüşün" yazılmaz; sayfadaki tek şube notu yeterlidir (#1110).
 */
export function creditsDescription({ canPurchase, isAccountWorkshop, shared }: {
  canPurchase: boolean
  isAccountWorkshop: boolean
  shared: boolean
}): string {
  if (canPurchase || !isAccountWorkshop) {
    return `VIN ve TecDoc sorguları ${shared ? "hesabın tüm şubeleriyle paylaşılan " : ""}aynı aylık katalog hakkını kullanır. Kullanım her ayın başında yenilenir.`
  }
  return `VIN ve TecDoc, ${shared ? "hesap genelinde paylaşılan " : ""}aynı aylık hakkı kullanır. Paket değişikliği için yöneticinizle görüşün.`
}

/** Kredi hakkı yokken alt satır; şubede satın alma ana şubededir (#1110). */
export function creditsMissingHint(isAccountWorkshop: boolean): string {
  return isAccountWorkshop
    ? "Şaseden parça ek özelliktir; Ayarlar → Paketler’den satın alabilirsiniz."
    : "Şaseden parça ek özelliktir; ana şubeden satın alınır."
}

/** Ruhsat okuma hücresinin bilgi metni; admin ek hakkı varsa notu eklenir (#1113). */
export function ocrFairUseDescription(ocr: Pick<OcrFairUseSummary, "limit" | "extra">): string {
  const base = `Ruhsat okuma adil kullanım sınırı aylık ${formatNumber(ocr.limit)} taramadır; hesabın tüm şubeleri aynı hakkı paylaşır. Aynı görselin yeniden okunması sayılmaz. Her ayın 1’inde yenilenir.`
  const extraNote = ocrFairUseExtraNote(ocr.extra)
  return extraNote ? `${base} ${extraNote}` : base
}

/** Sayacın altındaki ek hak satırı (#1113); ek hak yoksa `null`. */
export function ocrFairUseExtraLine(extra: number): string | null {
  return extra > 0 ? `Sınıra ${formatNumber(extra)} ek tarama dahil; ayın 1’inde sıfırlanır` : null
}

/** Ruhsat OCR adil kullanım hücresi (#1051): yalnız özellik açık atölyede çizilir. */
function OcrFairUseCell({ ocr, shared }: { ocr: OcrFairUseSummary; shared: boolean }) {
  const renews = formatTrLongDate(ocr.renewsAt)
  // Eşzamanlı okumalar sınırı birkaç adet aşabilir; gösterimde sınırda tut.
  const shown = Math.min(ocr.used, ocr.limit)
  // Uyarı kararı yuvarlanmış yüzdeyle değil kesin sayıyla (799/1000 henüz uyarı değil).
  const nearLimit = ocr.used >= ocrFairUseWarningThreshold(ocr.limit)
  const extraLine = ocrFairUseExtraLine(ocr.extra)
  return (
    <div className="flex min-w-0 flex-col">
      <UsageHeading title="Ruhsat okuma" icon={ScanLine} description={ocrFairUseDescription(ocr)} />
      <div className="mt-4">
        <p className="text-sm font-semibold tabular-nums">{formatNumber(shown)} <span className="font-normal text-muted-foreground">/ {formatNumber(ocr.limit)}</span></p>
        <Meter label="Aylık ruhsat okuma kullanımı" used={shown} limit={ocr.limit} />
        {extraLine && <p className="mt-1.5 text-xs text-muted-foreground">{extraLine}</p>}
        {shared && <p className="mt-1.5 text-xs text-muted-foreground">Hesap genelinde, tüm şubeler için</p>}
      </div>
      {/* Diğer hücrelerin düğme satırıyla aynı hizada duran alt satır (bağlantı yok). */}
      <div className="mt-auto flex min-h-8 items-end pt-5">
        {ocr.exceeded ? (
          <p className="text-xs text-destructive-strong">Sınıra ulaşıldı; bilgileri elle girebilirsiniz. {renews} tarihinde yenilenir.</p>
        ) : nearLimit ? (
          <p className="text-xs text-warning-strong">Sınıra yaklaşıldı: bu ay {formatNumber(ocr.remaining)} tarama kaldı.</p>
        ) : (
          <p className="text-xs text-muted-foreground">{renews} tarihinde yenilenir</p>
        )}
      </div>
    </div>
  )
}

export function BillingUsagePanel({ plan, seatUsage, extraSeats, quota, ocr, canPurchase, isAccountWorkshop = true }: {
  plan: PlanState
  seatUsage: SeatUsage
  extraSeats: number
  quota: WorkshopQuotaUsage
  /** Ruhsat OCR adil kullanımı; özellik kapalıysa verilmez (#1051). */
  ocr?: OcrFairUseSummary
  canPurchase: boolean
  isAccountWorkshop?: boolean
}) {
  const shared = quota.workshopCount > 1
  const seats = summarizeSeatUsage({ ...seatUsage, includedSeats: plan.includedSeats, extraSeats })
  return (
    <section id="kullanim" aria-label="Paket kullanımı" className="scroll-mt-24 border-t">
      <div className={ocr ? "grid gap-5 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-4" : "grid gap-5 p-4 sm:grid-cols-3 sm:p-5"}>
        <div className="flex min-w-0 flex-col">
          <UsageHeading title="Koltuklar" icon={Users} description="Aktif üyeler ve bekleyen davetler koltuk hakkınızdan düşer." />
          <div className="mt-4">
            <p className="text-sm font-semibold tabular-nums">{seats.used.toLocaleString("tr-TR")} <span className="font-normal text-muted-foreground">/ {seats.limit.toLocaleString("tr-TR")}</span></p>
            <Meter label="Koltuk kullanımı" used={seats.used} limit={seats.limit} />
          </div>
          <div className="mt-auto pt-5"><Button asChild variant="outline" size="sm"><Link href={MANAGE_MEMBERS_HREF}>Üyeleri yönet</Link></Button></div>
        </div>
        <div className="flex min-w-0 flex-col">
          <UsageHeading title="Kullanımlar" icon={Camera} description="Fotoğraf hakkı her araç kabulü için ayrıdır. Silinmiş fotoğraflar aktif kullanıma dahil edilmez." />
          <div className="mt-4">
            <p className="text-sm font-semibold">{plan.accessTier === "lite" ? "Fotoğraf hakkı yok" : <>{PHOTO_UPLOAD_POLICY.maxActivePerWorkOrder} <span className="font-normal text-muted-foreground">fotoğraf / araç kabulü</span></>}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">Araç kabul bazında kullanımı görün</p>
          </div>
          <div className="mt-auto pt-5"><Button asChild variant="outline" size="sm"><Link href="/settings/billing/record-usage">Kullanım <ChevronRight className="size-3.5" /></Link></Button></div>
        </div>
        <div className="flex min-w-0 flex-col">
          <UsageHeading title="Krediler" icon={Coins} description={creditsDescription({ canPurchase, isAccountWorkshop, shared })} />
          <div className="mt-4">
            {quota.totalCap > 0 ? (
              <><p className="text-sm font-semibold tabular-nums">{quota.used.toLocaleString("tr-TR")} <span className="font-normal text-muted-foreground">/ {quota.totalCap.toLocaleString("tr-TR")}</span></p><Meter label="Aylık katalog kredisi kullanımı" used={quota.used} limit={quota.totalCap} />{shared && <p className="mt-1.5 text-xs text-muted-foreground">Hesap genelinde, tüm şubeler için</p>}</>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">Paketinizde bulunmuyor</p>
                <p className="mt-1.5 text-xs text-muted-foreground">{creditsMissingHint(isAccountWorkshop)}</p>
              </>
            )}
          </div>
          <div className="mt-auto pt-5"><Button asChild variant="outline" size="sm"><Link href="/settings/billing/automation-credit-usage">Kullanım <ChevronRight className="size-3.5" /></Link></Button></div>
        </div>
        {ocr && <OcrFairUseCell ocr={ocr} shared={shared} />}
      </div>
    </section>
  )
}
