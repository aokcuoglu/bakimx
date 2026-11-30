import { AppShell } from "@/components/layout/app-shell"
import { BillingPlanManager } from "@/components/billing/billing-plan-manager"
import { BranchManagedNotice } from "@/components/billing/branch-managed-notice"
import { BranchCloseSection } from "@/components/billing/branch-close-section"
import { PendingPaymentNotice } from "@/components/billing/pending-payment-notice"
import { getAccountBillingContext } from "@/lib/billing/account-context"
import { getHavaleInstructions } from "@/lib/billing/provider"
import { resolveAddonRowViews } from "@/lib/billing/addon-row-state"
import { evaluateBranchSlotCancelEligibility } from "@/lib/billing/branch-slots"
import { resolveAddonLanding } from "@/lib/billing/addon-landing"
import { getReferralDiscountBps } from "@/lib/billing/referral-discount"
import { getBranchCloseOverview } from "@/lib/branches/close-branch-db"

export const metadata = { title: "Paketler" }

export default async function SettingsPlansPage({
  searchParams,
}: {
  searchParams: Promise<{ addon?: string | string[] }>
}) {
  const { addon } = await searchParams
  const { user, workshop, plan, ownedTier, planName, pendingOrder, seatUsage, canPurchase, isAccountWorkshop, accountWorkshopName, accountSwitch, paidAddonKeys, paidBranchSlots, offerableAddonKeys, trialOpenAddonKeys, maxFirstPurchaseBranchSlots, branchSlots, addonCancel } =
    await getAccountBillingContext()

  const addonViews = resolveAddonRowViews(workshop, { isAccountWorkshop })
  // `?addon=<anahtar>` kilitli yüzeylerden gelir; yalnız gerçekten satın alınabilirse pencere açılır.
  const requested = Array.isArray(addon) ? addon[0] : addon
  const { initialAddon, notice } = resolveAddonLanding({
    requested,
    views: addonViews,
    canPurchase,
    hasPendingOrder: !!pendingOrder,
    branchCancelPending: addonCancel.branchSlots.pending,
    addonCancelPending: addonCancel.pending,
  })
  // #1176: şube kapatma yalnız ana şubede, sahibe ve taklit modu dışında görünür.
  const closableBranches =
    isAccountWorkshop && user.role === "owner" && !user.impersonatorAdminId
      ? await getBranchCloseOverview(workshop, user.id)
      : null

  // #1193: kapatma penceresi "Çoklu şube" satırına yalnız kapatmadan SONRA ek hak iptali gerçekten
  // mümkün olacaksa bağlanır: aynı sunucu kuralı, bir şube eksik kullanımla ve bekleyen sipariş dahil.
  const slotCancelAfterClose =
    closableBranches !== null &&
    canPurchase &&
    evaluateBranchSlotCancelEligibility({
      isAccountWorkshop,
      subscriptionStatus: workshop.subscriptionStatus,
      currentPeriodEnd: workshop.currentPeriodEnd,
      now: new Date(),
      quantity: 1,
      addons: workshop.addons,
      extraBranchSlots: workshop.extraBranchSlots,
      paidBranchSlots: workshop.paidBranchSlots,
      used: Math.max(0, branchSlots.used - 1),
      hasPendingOrder: !!pendingOrder,
      existing: workshop.addonCancellations,
    }).ok

  return (
    <AppShell pageTitle="Paketler" wide workshopName={workshop.name}>
      <div className="space-y-7">
        {accountWorkshopName && <BranchManagedNotice accountName={accountWorkshopName} accountSwitch={accountSwitch} />}
        {pendingOrder && <PendingPaymentNotice canPurchase={canPurchase} order={{
          planTier: pendingOrder.planTier,
          billingCycle: pendingOrder.billingCycle,
          amountMinor: pendingOrder.amountMinor,
          method: pendingOrder.method,
          reference: pendingOrder.reference,
          type: pendingOrder.type,
          addonLines: pendingOrder.addonLines,
        }} />}
        <BillingPlanManager
          addonViews={addonViews}
          initialAddon={initialAddon}
          addonNotice={notice ?? undefined}
          ownedTier={ownedTier}
          currentPlanName={planName}
          currentCycle={workshop.billingCycle}
          currentPeriodEnd={workshop.currentPeriodEnd}
          isTrialing={plan.isTrialing}
          trialDaysLeft={plan.trialDaysLeft}
          workshopName={workshop.name}
          hasPendingOrder={!!pendingOrder}
          pendingReference={pendingOrder?.reference}
          pendingMethod={pendingOrder?.method}
          pendingAmountMinor={pendingOrder?.amountMinor}
          pendingPlanTier={pendingOrder?.planTier}
          pendingCycle={pendingOrder?.billingCycle}
          canPurchase={canPurchase}
          isAccountWorkshop={isAccountWorkshop}
          defaultInvoiceTitle={workshop.invoiceTitle || workshop.name}
          defaultTaxNumber={workshop.taxNumber || ""}
          defaultTaxOffice={workshop.taxOffice || ""}
          seatUsage={seatUsage}
          extraSeats={Math.max(0, workshop.extraSeats)}
          havale={getHavaleInstructions()}
          referralDiscountBps={getReferralDiscountBps(workshop)}
          paidAddonKeys={paidAddonKeys}
          paidBranchSlots={paidBranchSlots}
          offerableAddonKeys={offerableAddonKeys}
          trialOpenAddonKeys={trialOpenAddonKeys}
          maxBranchSlots={maxFirstPurchaseBranchSlots}
          branchSlots={branchSlots}
          addonCancel={addonCancel}
        />
        {closableBranches && <BranchCloseSection branches={closableBranches} slotCancelAfterClose={slotCancelAfterClose} />}
      </div>
    </AppShell>
  )
}
