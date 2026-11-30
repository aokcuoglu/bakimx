import "server-only"

import { redirect } from "next/navigation"
import { getAppData } from "@/app/(app)/data"
import { resolveBillingAccount } from "@/lib/billing/account"
import { prisma } from "@/lib/db"
import { canSwitchToAccountWorkshop } from "@/lib/billing/account-switch"
import { findActiveMembership } from "@/lib/membership"
import { effectiveRenewalAddonInputs, isAddonPeriodOpen, offerableFirstPurchaseAddonKeys, trialOpenAddonKeys } from "@/lib/billing/addon-pricing"
import { buildAddonCancelState, EMPTY_ADDON_CANCEL_STATE } from "@/lib/billing/addon-cancellation"
import { getBranchSlotUsage } from "@/lib/billing/branch-slot-usage"
import { buildBranchSlotCancelView, evaluateFirstPurchaseBranchSlots } from "@/lib/billing/branch-slots"
import { effectiveOcrFairUseLimit } from "@/lib/ocr/fair-use-shared"
import { ADDON_OCR_FAIR_USE_LIMIT, getPlanState, type PlanTier } from "@/lib/plan"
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
  const [accountWorkshop, accountMembership] = account.isAccountWorkshop
    ? [null, null]
    : await Promise.all([
        prisma.workshop.findUnique({
          where: { id: account.accountWorkshopId },
          select: { name: true, ocrExtraScans: true, ocrExtraScansMonth: true },
        }),
        findActiveMembership(user.id, account.accountWorkshopId),
      ])
  const accountWorkshopName = account.isAccountWorkshop ? null : (accountWorkshop?.name ?? "ana şube")
  // #1113: ek ruhsat okuma hakkı hesap satırında; şubede hesap satırı yoksa ticari sabit.
  const ocrFairUseLimit = account.isAccountWorkshop
    ? effectiveOcrFairUseLimit(workshop)
    : accountWorkshop
      ? effectiveOcrFairUseLimit(accountWorkshop)
      : ADDON_OCR_FAIR_USE_LIMIT
  // #1132: ana şubede aktif üyelik sunucuda doğrulanırsa şube notunda geçiş düğmesi çıkar.
  const accountSwitch =
    !account.isAccountWorkshop &&
    canSwitchToAccountWorkshop({
      isAccountWorkshop: account.isAccountWorkshop,
      isImpersonating: Boolean(user.impersonatorAdminId),
      membership: accountMembership,
    })
      ? { workshopId: account.accountWorkshopId }
      : null
  const slotUsage = await getBranchSlotUsage(workshop, account)
  const plan = getPlanState(workshop)
  const ownedTier = workshop.subscriptionStatus === "active" ? (workshop.planTier as PlanTier) : null
  const planName = getPlanPackage(ownedTier ?? plan.tier)?.name ?? plan.tier
  const now = new Date()
  // #1053: açık ücretli dönemi olmayan hesap paketle birlikte ek özellik seçebilir; şubede boş.
  // #1052: iptal edilip dönemi kapanmış ek özellik yeniden sunulur (girdi henüz uygulanmamış olsa da).
  const offerableAddonKeys = offerableFirstPurchaseAddonKeys({
    isAccountWorkshop: account.isAccountWorkshop,
    subscriptionStatus: workshop.subscriptionStatus,
    currentPeriodEnd: workshop.currentPeriodEnd,
    addons: workshop.addons,
    paidAddons: workshop.paidAddons,
    addonCancellations: workshop.addonCancellations,
    now,
  })

  const renewal = account.isAccountWorkshop ? effectiveRenewalAddonInputs(workshop) : { keys: [], paidBranchSlots: 0 }
  return {
    user, workshop, plan, ownedTier, planName, pendingOrder, seatUsage,
    isAccountWorkshop: account.isAccountWorkshop,
    /** Hesabın müşteri şubeleri — hesap geneli sayaçlar için (ruhsat OCR adil kullanımı, #1051). */
    accountWorkshopIds: account.workshopIds,
    /** Ruhsat OCR etkin aylık sınırı: ticari sabit + hesabın bu ayki ek hakkı (#1113). */
    ocrFairUseLimit,
    /** Şubedeyken hesap (ana şube) atölyesinin adı; hesap atölyesinde null (#1050). */
    accountWorkshopName,
    /** Şubede ve ana şubede aktif üyelik varken geçiş hedefi; aksi halde null (#1132). */
    accountSwitch,
    /** Yenilemede tahsil edilecek satın alınmış ek özellikler; yalnız hesap atölyesinde (#1049). */
    paidAddonKeys: renewal.keys,
    /** Yenilemede tahsil edilecek ücretli ek şube hakkı sayısı; yalnız hesap atölyesinde (#1087). */
    paidBranchSlots: renewal.paidBranchSlots,
    /** Paket satın alımında seçtirilecek ek özellikler (#1053); açık dönemde ve şubede boş. */
    offerableAddonKeys,
    /** Sunulanlardan denemede şu an açık olanlar (#1053). */
    trialOpenAddonKeys: trialOpenAddonKeys(offerableAddonKeys, plan),
    /** Paket satın alımında eklenebilecek en çok ek şube hakkı (#1121); açık dönemde ve şubede 0. */
    maxFirstPurchaseBranchSlots: evaluateFirstPurchaseBranchSlots({
      isAccountWorkshop: account.isAccountWorkshop,
      periodOpen: isAddonPeriodOpen(workshop, now),
      extraBranchSlots: workshop.extraBranchSlots,
      requested: 0,
    }).max,
    /** Dönem sonu iptal edilebilir / iptali bekleyen ek özellikler; yalnız hesap atölyesinde (#1052). */
    addonCancel: buildAddonCancelState({
      isAccountWorkshop: account.isAccountWorkshop,
      subscriptionStatus: workshop.subscriptionStatus,
      currentPeriodEnd: workshop.currentPeriodEnd,
      paidAddons: workshop.paidAddons,
      addons: workshop.addons,
      addonCancellations: workshop.addonCancellations,
      branchSlots: account.isAccountWorkshop
        ? buildBranchSlotCancelView({
            subscriptionStatus: workshop.subscriptionStatus,
            currentPeriodEnd: workshop.currentPeriodEnd,
            addons: workshop.addons,
            addonCancellations: workshop.addonCancellations,
            extraBranchSlots: workshop.extraBranchSlots,
            paidBranchSlots: workshop.paidBranchSlots,
            usedBranchSlots: slotUsage.used,
            now,
          })
        : EMPTY_ADDON_CANCEL_STATE.branchSlots,
      now,
    }),
    /** Şube hakkı durumu (kullanılan/limit/ücretli/tanımlı/alınabilir); şubede hesap değerleri. */
    branchSlots: {
      used: slotUsage.used,
      limit: slotUsage.limit,
      paid: slotUsage.paid,
      pendingCancel: slotUsage.pendingCancel,
      granted: slotUsage.granted,
      maxPurchasable: slotUsage.maxPurchasable,
    },
    canPurchase: actorCan(user, "billing.manage") && account.isAccountWorkshop,
  }
}
