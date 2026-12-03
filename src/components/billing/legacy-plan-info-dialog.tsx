"use client"

import { useId } from "react"
import Link from "next/link"
import { Info, TriangleAlert } from "lucide-react"
import { DetailField } from "@/components/shared/detail-surface"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { formatAddonMinor } from "@/lib/billing/addon-pricing"
import {
  LEGACY_BRANCH_NOTE_CLOSES,
  LEGACY_BRANCH_NOTE_CLOSES_NO_BRANCHES,
  LEGACY_BRANCH_NOTE_KEEPS,
  LEGACY_CLOSING_ADDONS_EMPTY,
  LEGACY_CLOSING_ADDONS_HEADING,
  LEGACY_CLOSING_ADDONS_NOTE,
  LEGACY_NO_REFUND_NOTE,
  LEGACY_PERIOD_END_LOCK_NOTE,
  LEGACY_PLAN_INFO_DESCRIPTION,
  LEGACY_PLAN_INFO_TITLE,
  LEGACY_SEAT_OVERFLOW_ARRANGE_NOTE,
  LEGACY_SEAT_OVERFLOW_LINK_LABEL,
  LEGACY_SEAT_OVERFLOW_TITLE,
  legacyPlanPeriodLine,
  legacySeatOverflow,
  legacySeatOverflowOutcomeLine,
  legacySeatOverflowUsageLine,
  type LegacyPlanManageInfo,
} from "@/lib/billing/legacy-plan-notice"
import { MANAGE_MEMBERS_HREF } from "@/components/billing/billing-usage-panel"
import { getDiscountedPlanPriceMinor } from "@/lib/billing/referral-discount"
import { formatTrLongDate } from "@/lib/format-date"
import { SERVICE_PACKAGE } from "@/lib/plans-catalog"

type LegacyPlanInfoProps = {
  planName: string
  info: LegacyPlanManageInfo
  referralDiscountBps?: number
  /** Kullanımdaki ek şube sayısı; şube notunun hangi biçimde yazılacağını seçer. */
  branchesUsed?: number
  /** Bugünkü koltuk kullanımı; hakkı aşıyorsa satın alma uyarısı çıkar (#1432). */
  seatUsage?: { activeUsers: number; pendingInvites: number }
}

/**
 * Dönemi süren eski paketin "Paketi yönet" penceresi (#1406): yalnız bilgi.
 * Ödenmiş dönem açıkken Servis Paketi'ne geçiş sunucuda reddedildiği için onay
 * düğmesi, fatura alanı ya da dönem seçimi yoktur; dönem sonunda neyin
 * değişeceği anlatılır.
 */
export function LegacyPlanInfoDialog({
  open,
  onOpenChange,
  ...content
}: LegacyPlanInfoProps & {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{LEGACY_PLAN_INFO_TITLE}</DialogTitle>
          <DialogDescription>{LEGACY_PLAN_INFO_DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <LegacyPlanInfoContent {...content} />
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">Kapat</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Pencerenin gövdesi; portalsız çizildiği için birim testinde de okunur. */
export function LegacyPlanInfoContent({ planName, info, referralDiscountBps = 0, branchesUsed = 0, seatUsage }: LegacyPlanInfoProps) {
  const headingId = useId()
  const periodEnd = formatTrLongDate(info.periodEnd)
  const monthly = formatAddonMinor(getDiscountedPlanPriceMinor(SERVICE_PACKAGE.tier, "monthly", referralDiscountBps))
  const yearly = formatAddonMinor(getDiscountedPlanPriceMinor(SERVICE_PACKAGE.tier, "yearly", referralDiscountBps))
  const seatOverflow = seatUsage ? legacySeatOverflow({ ...seatUsage, limit: info.seats.next }) : null
  const branchNote = !info.branchCreationCloses
    ? LEGACY_BRANCH_NOTE_KEEPS
    : branchesUsed > 0
      ? LEGACY_BRANCH_NOTE_CLOSES
      : LEGACY_BRANCH_NOTE_CLOSES_NO_BRANCHES

  return (
    <>
      <Alert variant="info" role="status">
        <Info aria-hidden="true" />
        <AlertDescription>{legacyPlanPeriodLine(periodEnd)}</AlertDescription>
      </Alert>

      <div className="overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--border)] [--dash-sep:var(--border)]">
        <DetailField label="Mevcut paket">{planName}</DetailField>
        <DetailField label="Dönem sonu">{periodEnd}</DetailField>
        <DetailField label="Sonraki paket" stack>
          {SERVICE_PACKAGE.name} · {monthly}/ay ya da {yearly}/yıl · KDV dahil
        </DetailField>
        <DetailField label="Kullanıcı">
          {info.seats.current} → {info.seats.next} kullanıcı
        </DetailField>
      </div>

      {seatOverflow && (
        <Alert variant="warning" role="status">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{LEGACY_SEAT_OVERFLOW_TITLE}</AlertTitle>
          <AlertDescription>
            <p>{legacySeatOverflowUsageLine(seatOverflow)}</p>
            <p>{legacySeatOverflowOutcomeLine(seatOverflow)}</p>
            <p>
              {LEGACY_SEAT_OVERFLOW_ARRANGE_NOTE} <Link href={MANAGE_MEMBERS_HREF}>{LEGACY_SEAT_OVERFLOW_LINK_LABEL}</Link>
            </p>
          </AlertDescription>
        </Alert>
      )}

      <section aria-labelledby={headingId} className="space-y-2">
        <h3 id={headingId} className="text-sm font-semibold text-foreground">
          {LEGACY_CLOSING_ADDONS_HEADING}
        </h3>
        {info.closingAddons.length > 0 ? (
          <>
            <p className="text-sm leading-5 text-muted-foreground">{LEGACY_CLOSING_ADDONS_NOTE}</p>
            <ul className="divide-y overflow-hidden rounded-md shadow-[inset_0_0_0_1px_var(--border)]">
              {info.closingAddons.map((addon) => (
                <li key={addon.key} className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <span className="min-w-0 font-medium text-foreground">{addon.name}</span>
                  {addon.monthlyPrice !== null && (
                    <span className="text-muted-foreground sm:shrink-0 sm:text-right">
                      {formatAddonMinor(addon.monthlyPrice * 100)}/ay · KDV dahil
                      {addon.unit === "extraBranch" && <span className="block">ek şube başına</span>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-sm leading-5 text-muted-foreground">{LEGACY_CLOSING_ADDONS_EMPTY}</p>
        )}
      </section>

      <div className="space-y-2 text-sm leading-5 text-muted-foreground">
        <p>
          {branchNote} {LEGACY_PERIOD_END_LOCK_NOTE}
        </p>
        <p>{LEGACY_NO_REFUND_NOTE}</p>
      </div>
    </>
  )
}
