"use server"

import { revalidatePath } from "next/cache"
import { getCurrentUserWithWorkshop } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { checkoutInAppSchema } from "@/lib/validations/billing"
import { getPlanPriceMinor } from "@/lib/billing/pricing"
import { generateOrderReference } from "@/lib/billing/reference"
import { computeUpgradeAmountMinor } from "@/lib/billing/proration"
import { getDiscountedPlanPriceMinor, getOrderReferralDiscountBps, getReferralDiscountBps } from "@/lib/billing/referral-discount"
import { deriveBillingOrderType } from "@/lib/billing/order-type"
import { DOWNGRADE_BLOCKED_MESSAGE, isDowngradeBlocked } from "@/lib/billing/plan-change"
import { createBillingTaxSnapshot } from "@/lib/billing/tax"
import type { BillingCycle } from "@prisma/client"
import type { PlanTier } from "@/lib/plan"
import { actorCan } from "@/lib/roles"
import { canCancelPendingCardOrder } from "@/lib/billing/cancellation"
import { releaseExpiredAddonOrders } from "@/lib/billing/release-expired-addon-orders"
import { resolveBillingAccount } from "@/lib/billing/account"
import { withDueAddonCancellationsApplied } from "@/lib/billing/apply-addon-cancellations"
import { evaluateFirstPurchaseBranchSlots, maxPurchasableBranchSlots } from "@/lib/billing/branch-slots"
import { effectiveRenewalAddonInputs, evaluatePackageAddonSelection, isAddonPeriodOpen, priceRenewalOrderAddonLines } from "@/lib/billing/addon-pricing"
import { Prisma } from "@prisma/client"

/**
 * Creates a pending-payment BillingOrder for the current workshop (upgrade /
 * renewal / first paid purchase). An admin later confirms the havale in /admin,
 * which activates the plan. workshopId is derived from the session — never the
 * client — to preserve tenant isolation.
 */
export async function createBillingOrder(input: {
  tier: string
  cycle: string
  method?: string
  invoiceTitle: string
  taxNumber: string
  taxOffice?: string
  /** #1053: paketle birlikte alınacak ek özellik anahtarları; tutar sunucuda. */
  addons?: string[]
  /** #1121: paketle birlikte eklenecek ek şube hakkı adedi; uygunluk ve tutar sunucuda. */
  branchSlots?: number
}): Promise<
  | { ok: true; reference: string; amountMinor: number; method: "card" | "havale" }
  | { ok: false; error: string }
> {
  const { user, workshop: sessionWorkshop } = await getCurrentUserWithWorkshop()
  // Rol kapısı EVET, plan yazma kilidi HAYIR: satın alma tam da planı bitmiş
  // atölyenin yapacağı iş; requireWritableWorkshop burada checkout'u kilitlerdi.
  if (!actorCan(user, "billing.manage")) {
    return { ok: false, error: "Bu işlem için yetkiniz yok." }
  }

  const parsed = checkoutInAppSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const data = parsed.data
  const tier = data.tier as PlanTier
  const cycle = data.cycle as BillingCycle

  // #1050: paket ve dönem hesaba aittir; şubeler devralır. Şubeden sipariş açılmaz.
  const billingAccount = await resolveBillingAccount(sessionWorkshop)
  if (!billingAccount.isAccountWorkshop) {
    return { ok: false, error: "Paket ana şubeden yönetilir. Ana şubeye geçip yenileyin." }
  }
  const now = new Date()
  // #1052: vadesi gelmiş dönem sonu iptali yenilemeden önce uygulanır ve ek
  // özellik alanları taze okunur; bayat satır kapanmış özelliği fiyatlardı.
  const workshop = await withDueAddonCancellationsApplied(sessionWorkshop, now)

  // Tekrar mükerrer talebi engelle: aynı workshop'un zaten bekleyen bir siparişi
  // varsa (hesap üzerinden) VEYA aynı vergi/TC no ile başka bir workshop'un
  // bekleyen siparişi varsa (kimlik üzerinden) yeni talep oluşturulamaz.
  const pendingScope = { OR: [{ workshopId: workshop.id }, { workshop: { taxNumber: data.taxNumber } }] }
  // Dönemi bitmiş, canlı ödemesi olmayan ek özellik siparişi yenilemeyi kilitlemesin (#829).
  await releaseExpiredAddonOrders(pendingScope)
  const duplicatePending = await prisma.billingOrder.findFirst({
    where: { status: "pending_payment", ...pendingScope },
    select: { workshopId: true },
  })
  if (duplicatePending) {
    return {
      ok: false,
      error:
        duplicatePending.workshopId === workshop.id
          ? "Zaten bekleyen bir paket talebiniz var. Ödemeniz onaylanana kadar yeni bir talep oluşturamazsınız."
          : "Bu vergi/TC kimlik numarasına ait bekleyen bir paket talebi zaten var.",
    }
  }

  // Açık (ödenmiş) dönemde alt pakete geçiş yok — iade olmadığı için dönem
  // ortası düşürme ödenmiş hakları boşa harcar. Yenileme ve yükseltme serbest.
  // Dönemi bitmiş eski bir paket (ör. premium) Servis Paketi'ni alabilir (#782).
  if (
    isDowngradeBlocked({
      subscriptionStatus: workshop.subscriptionStatus,
      planTier: workshop.planTier,
      currentPeriodEnd: workshop.currentPeriodEnd,
      targetTier: tier,
      now,
    })
  ) {
    return { ok: false, error: DOWNGRADE_BLOCKED_MESSAGE }
  }

  // #1053: açık ücretli dönemi olmayan hesap paketle birlikte ek özellik
  // seçebilir. Uygunluk ve tutar sunucuda; istemciden yalnız anahtar gelir.
  const selection = evaluatePackageAddonSelection({
    isAccountWorkshop: billingAccount.isAccountWorkshop,
    subscriptionStatus: workshop.subscriptionStatus,
    currentPeriodEnd: workshop.currentPeriodEnd,
    addons: workshop.addons,
    paidAddons: workshop.paidAddons,
    addonCancellations: workshop.addonCancellations,
    selected: data.addons,
    now,
  })
  if (!selection.ok) return { ok: false, error: selection.error }
  // #1121: ilk satın almada adetli ek şube hakkı. Yalnız açık ücretli dönemi
  // olmayan hesap atölyesi; tavan hesabın tanımlı hakkından hesaplanır.
  const branchSelection = evaluateFirstPurchaseBranchSlots({
    isAccountWorkshop: billingAccount.isAccountWorkshop,
    periodOpen: isAddonPeriodOpen(workshop, now),
    extraBranchSlots: workshop.extraBranchSlots,
    requested: data.branchSlots,
  })
  if (!branchSelection.ok) return { ok: false, error: branchSelection.error }

  // Sipariş tipini türet. Aktif + aynı paket talebi KASITLI olarak reddedilmez:
  // "renewal" olarak işlenir (dönem sonundan uzar, gün kaybı yok — bkz. activate.ts).
  // Aynı paket için mükerrer talep, yukarıdaki bekleyen-sipariş guard'ı ile
  // zaten engellenmiştir; bu yüzden burada ayrı bir "zaten sahipsiniz" reddi yok.
  const type = deriveBillingOrderType({
    subscriptionStatus: workshop.subscriptionStatus,
    planTier: workshop.planTier,
    currentPeriodEnd: workshop.currentPeriodEnd,
    targetTier: tier,
    now,
  })

  // Paket değişimleri mevcut davranışı koruyarak kullanılmayan dönem kredisini
  // uygular; tip alanı hakediş için gerçek yükseltme/düşürmeyi ayrıca ayırır.
  const referralDiscountBps = getReferralDiscountBps(workshop, now)
  const catalogAmountMinor = getPlanPriceMinor(tier, cycle)
  const discountedAmountMinor = getDiscountedPlanPriceMinor(tier, cycle, referralDiscountBps)
  const previousOrder = type === "upgrade" || type === "downgrade"
    ? await prisma.billingOrder.findFirst({
        where: { workshopId: workshop.id, status: "confirmed", type: { not: "addon" } },
        orderBy: [{ confirmedAt: "desc" }, { createdAt: "desc" }],
        select: { billingSnapshot: true },
      })
    : null
  const previousDiscountBps = getOrderReferralDiscountBps(previousOrder?.billingSnapshot)
  const packageAmountMinor =
    type === "upgrade" || type === "downgrade"
      ? computeUpgradeAmountMinor({
          currentTier: workshop.planTier as PlanTier,
          currentCycle: (workshop.billingCycle ?? "monthly") as BillingCycle,
          currentPeriodEnd: workshop.currentPeriodEnd,
          newTier: tier,
          newCycle: cycle,
          now,
          currentPriceMinor: getDiscountedPlanPriceMinor(workshop.planTier as PlanTier, (workshop.billingCycle ?? "monthly") as BillingCycle, previousDiscountBps),
          newPriceMinor: discountedAmountMinor,
        })
      : discountedAmountMinor
  // #1049: hesap atölyesinin satın alınmış ek özellikleri paket siparişine tam
  // dönem fiyatıyla eklenir (upgrade'de de kredisiz). Şube siparişleri taşımaz.
  // (Dönem içi alt pakete geçiş yukarıda reddedildiği için burada downgrade kalmaz.)
  // #1053: ilk satın almada seçilen ek özellikler de aynı kurala, tam dönem fiyatına girer.
  // #1052: ücretli kısım, sipariş kilit altında açılırken yeniden doğrulanmak üzere saklanır.
  // #1121: tek `multiBranch` kalemi = yenilenen ücretli hak + bu siparişte eklenen hak.
  const renewalAtPricing = effectiveRenewalAddonInputs(workshop)
  const addonLines = priceRenewalOrderAddonLines({
    renewal: renewalAtPricing,
    selectedKeys: selection.keys,
    addedBranchSlots: branchSelection.added,
    cycle,
  })
  const addonAmountMinor = addonLines.reduce((sum, l) => sum + l.amountMinor, 0)
  const amountMinor = packageAmountMinor + addonAmountMinor
  const taxSnapshot = createBillingTaxSnapshot(amountMinor)

  const billingSnapshot = {
    invoiceTitle: data.invoiceTitle,
    taxNumber: data.taxNumber,
    taxOffice: data.taxOffice ?? "",
    name: workshop.name,
    address: workshop.address,
    email: workshop.email,
    phone: workshop.phone,
    referralDiscountBps,
    catalogAmountMinor,
    packageAmountMinor,
    addonAmountMinor,
    selectedAddonKeys: selection.keys,
    // #1121: aktivasyon bu adedi hak olarak ekler; sipariş açıldıktan sonra değişmez.
    addedBranchSlots: branchSelection.added,
  }

  // Persist invoice/tax info on the workshop, keep the legacy admin "talep"
  // badge working (requestedPlanTier), and create the order. Retry on the rare
  // reference collision (unique constraint).
  for (let attempt = 0; attempt < 5; attempt++) {
    const reference = generateOrderReference()
    try {
      const created = await prisma.$transaction(async (tx) => {
        // #1052: fiyatlama ile sipariş arasında iptal/geri alma ya da vadesi
        // gelen iptal araya girerse eski ek özellik listesiyle sipariş açılmasın.
        // Kilit sırası diğer faturalama yazımlarıyla aynı: önce hesap satırı.
        await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${workshop.id} FOR UPDATE`
        const fresh = await tx.workshop.findUnique({
          where: { id: workshop.id },
          select: { paidAddons: true, addons: true, addonCancellations: true, extraBranchSlots: true, paidBranchSlots: true },
        })
        const freshRenewal = fresh ? effectiveRenewalAddonInputs(fresh) : null
        if (!fresh || !freshRenewal || !sameAddonKeys(freshRenewal.keys, renewalAtPricing.keys)) return { stale: true as const }
        // #1121: fiyatlanan şube hakkı ve eklenecek adedin tavanı kilit altında yeniden doğrulanır.
        if (
          freshRenewal.paidBranchSlots !== renewalAtPricing.paidBranchSlots ||
          branchSelection.added > maxPurchasableBranchSlots(fresh.extraBranchSlots)
        ) {
          return { stale: true as const }
        }
        await tx.workshop.update({
          where: { id: workshop.id },
          data: {
            invoiceTitle: data.invoiceTitle,
            taxNumber: data.taxNumber,
            taxOffice: data.taxOffice || null,
            requestedPlanTier: tier,
            planRequestedAt: new Date(),
          },
        })
        await tx.billingOrder.create({
          data: {
            workshopId: workshop.id,
            type,
            planTier: tier,
            previousPlanTier: type === "new_purchase" ? null : workshop.planTier,
            billingCycle: cycle,
            amountMinor,
            ...taxSnapshot,
            status: "pending_payment",
            method: data.method,
            reference,
            billingSnapshot,
            ...(addonLines.length > 0 ? { addonLines: addonLines as unknown as Prisma.InputJsonValue } : {}),
          },
        })
        return { stale: false as const }
      })
      if (created.stale) {
        return { ok: false, error: "Ek özellikleriniz ya da şube haklarınız bu sırada değişti. Sayfayı yenileyip tekrar deneyin." }
      }

      await AuditLogAction(
        workshop.id,
        user.id,
        "BillingOrder",
        reference,
        "billing_order_created",
        JSON.stringify({ tier, cycle, amountMinor, catalogAmountMinor, referralDiscountBps, netAmountMinor: taxSnapshot.netAmountMinor, packageAmountMinor, addonAmountMinor, addonKeys: addonLines.map((l) => l.key), selectedAddonKeys: selection.keys, addedBranchSlots: branchSelection.added, type, method: data.method })
      )
      // Burada yol yenileme YOK (#1312): Next, action içindeki herhangi bir yol yenilemesinde
      // çağıran rotayı (/checkout) yeniden çizer; sayfa yeni bekleyen siparişi görüp
      // yönlendirir ya da sihirbazı söker ve DonePanel / CardPaymentPanel kaybolur.
      // Hedef sayfalar (/settings/billing, /settings/plans, /admin) oturuma göre dinamik
      // çizilir, önbellekte bir şey yok; ileri gezinmede taze okunur. Bilinen sınır: tarayıcıda
      // Geri ile dönülen yumuşak gezinmeli sayfa sipariş öncesi görünümü gösterebilir
      // (yinelenen-bekleyen koruması ikinci siparişi yine reddeder).
      // Sözleşme: src/lib/billing/checkout-done-panel-contract.test.ts
      return { ok: true, reference, amountMinor, method: data.method }
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue // reference collision → retry
      console.error("[createBillingOrder] failed:", err)
      return { ok: false, error: "Sipariş oluşturulamadı. Lütfen tekrar deneyin." }
    }
  }
  return { ok: false, error: "Sipariş oluşturulamadı. Lütfen tekrar deneyin." }
}

function sameAddonKeys(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const sortedB = [...b].sort()
  return [...a].sort().every((key, i) => key === sortedB[i])
}

/** A card request can be withdrawn before the provider has an unsettled attempt.
 * The workshop row is shared with activation and payment initiation as a lock. */
export async function cancelPendingBillingOrder(reference: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { user, workshop } = await getCurrentUserWithWorkshop()
  if (!actorCan(user, "billing.manage")) return { ok: false, error: "Bu işlem için yetkiniz yok." }
  if (!/^BX-[A-Z0-9]+$/.test(reference)) return { ok: false, error: "Geçersiz sipariş." }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${workshop.id} FOR UPDATE`
      const order = await tx.billingOrder.findFirst({
        where: { reference, workshopId: workshop.id, status: "pending_payment" },
        include: { paymentTransactions: { where: { purpose: "purchase" }, select: { status: true, createdAt: true } } },
      })
      if (!order) return { ok: false as const, error: "Bekleyen sipariş bulunamadı. Sayfayı yenileyin." }
      if (order.method !== "card") return { ok: false as const, error: "Havale talebini iptal etmek için destek ekibiyle görüşün; ödeme yolda olabilir." }
      if (!canCancelPendingCardOrder(order.paymentTransactions, new Date())) {
        return { ok: false as const, error: "Kart işleminiz sürüyor veya son denemeniz yeni tamamlandı. Güvenli iptal için ödeme durumunu kontrol edip 24 saat sonra tekrar deneyin." }
      }
      const cancelled = await tx.billingOrder.updateMany({
        where: { id: order.id, workshopId: workshop.id, status: "pending_payment" },
        data: { status: "cancelled" },
      })
      if (!cancelled.count) return { ok: false as const, error: "Siparişin durumu değişti. Sayfayı yenileyin." }
      const otherPending = await tx.billingOrder.count({ where: { workshopId: workshop.id, status: "pending_payment" } })
      if (!otherPending) await tx.workshop.update({ where: { id: workshop.id }, data: { requestedPlanTier: null, planRequestedAt: null } })
      return { ok: true as const }
    })
    if (result.ok) {
      await AuditLogAction(workshop.id, user.id, "BillingOrder", reference, "billing_order_cancelled", JSON.stringify({ reason: "customer_request" }))
      revalidatePath("/settings/billing")
      revalidatePath("/settings/plans")
      revalidatePath("/admin")
    }
    return result
  } catch (error) {
    console.error("[cancelPendingBillingOrder] failed:", error)
    return { ok: false, error: "Talep iptal edilemedi. Lütfen tekrar deneyin." }
  }
}
