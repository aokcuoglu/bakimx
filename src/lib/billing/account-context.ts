import "server-only"

import { redirect } from "next/navigation"
import { getAppData } from "@/app/(app)/data"
import { resolveBillingAccount } from "@/lib/billing/account"
import { prisma } from "@/lib/db"
import { effectivePaidAddonKeys } from "@/lib/billing/addon-pricing"
import { buildAddonCancelState } from "@/lib/billing/addon-cancellation"
import { getBranchSlotUsage } from "@/lib/billing/branch-slot-usage"
import { effectivePaidBranchSlots } from "@/lib/billing/branch-slots"
import { getPlanState, type PlanTier } from "@/lib/plan"
import { getPlanPackage } from "@/lib/plans-catalog"
import { getSeatUsage } from "@/lib/rbac"
import { actorCan } from "@/lib/roles"
import { isTechnicianRestrictedRole } from "@/lib/technician-route-access"

/** Account subpages share the former /billing visibility boundary. */
export async function getAccountBillingContext() {
  const { user, workshop } = await getAppData()
  if (isTechnicianRestrictedRole(user.role)) redirect("/settings/account")
  if (!workshop) redirect("/dashboard")

  const [pendingOrder, seatUsage, account] = await Promise.all([
    prisma.billingOrder.findFirst({
      where: { workshopId: workshop.id, status: "pending_payment" },
      orderBy: { createdAt: "desc" },
    }),
    getSeatUsage(workshop.id),
    resolveBillingAccount(workshop),
  ])
  // #1050: şubede paket/ek özellik satın alınmaz; ana şube adı bilgi notu için okunur.
  const accountWorkshopName = account.isAccountWorkshop
    ? null
    : ((await prisma.workshop.findUnique({ where: { id: account.accountWorkshopId }, select: { name: true } }))?.name ??
      "ana şube")
  const slotUsage = await getBranchSlotUsage(workshop, account)
  const plan = getPlanState(workshop)
  const ownedTier = workshop.subscriptionStatus === "active" ? (workshop.planTier as PlanTier) : null
  const planName = getPlanPackage(ownedTier ?? plan.tier)?.name ?? plan.tier

  return {
    user, workshop, plan, ownedTier, planName, pendingOrder, seatUsage,
    isAccountWorkshop: account.isAccountWorkshop,
    /** Hesabın müşteri şubeleri — hesap geneli sayaçlar için (ruhsat OCR adil kullanımı, #1051). */
    accountWorkshopIds: account.workshopIds,
    /** Şubedeyken hesap (ana şube) atölyesinin adı; hesap atölyesinde null (#1050). */
    accountWorkshopName,
    /** Yenilemede tahsil edilecek satın alınmış ek özellikler; yalnız hesap atölyesinde (#1049). */
    paidAddonKeys: account.isAccountWorkshop ? effectivePaidAddonKeys(workshop) : [],
    /** Yenilemede tahsil edilecek ücretli ek şube hakkı sayısı; yalnız hesap atölyesinde (#1087). */
    paidBranchSlots: account.isAccountWorkshop ? effectivePaidBranchSlots(workshop) : 0,
    /** Dönem sonu iptal edilebilir / iptali bekleyen ek özellikler; yalnız hesap atölyesinde (#1052). */
    addonCancel: buildAddonCancelState({
      isAccountWorkshop: account.isAccountWorkshop,
      subscriptionStatus: workshop.subscriptionStatus,
      currentPeriodEnd: workshop.currentPeriodEnd,
      paidAddons: workshop.paidAddons,
      addons: workshop.addons,
      addonCancellations: workshop.addonCancellations,
      now: new Date(),
    }),
    /** Şube hakkı durumu (kullanılan/limit/ücretli/tanımlı/alınabilir); şubede hesap değerleri. */
    branchSlots: {
      used: slotUsage.used,
      limit: slotUsage.limit,
      paid: slotUsage.paid,
      granted: slotUsage.granted,
      maxPurchasable: slotUsage.maxPurchasable,
    },
    canPurchase: actorCan(user, "billing.manage") && account.isAccountWorkshop,
  }
}
