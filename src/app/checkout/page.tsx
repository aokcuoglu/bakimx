import { Clock } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"
import { getAppData } from "@/app/(app)/data"
import { redirectClosedBranchToRecovery } from "@/lib/branches/closed-session-redirect"
import { BranchCheckoutNotice } from "@/components/billing/branch-checkout-notice"
import { HavaleDetails } from "@/components/billing/havale-details"
import { PurchaseWizard } from "@/components/billing/purchase-wizard"
import { formatMinor } from "@/lib/billing/pricing"
import { getHavaleInstructions } from "@/lib/billing/provider"
import { prisma } from "@/lib/db"
import { findActiveMembership } from "@/lib/membership"
import { resolveBillingAccount } from "@/lib/billing/account"
import { isBranchLapsedUnderActiveAccount } from "@/lib/billing/branch-lapse"
import { healBranchLapse } from "@/lib/billing/branch-lapse-context"
import { evaluateFirstPurchaseBranchSlots } from "@/lib/billing/branch-slots"
import {
  describeBillingOrder,
  pendingOrderActivationSubject,
  effectiveRenewalAddonInputs,
  isAddonPeriodOpen,
  isReleasableExpiredAddonOrder,
  offerableFirstPurchaseAddonKeys,
  trialOpenAddonKeys,
} from "@/lib/billing/addon-pricing"
import { getPlanState, isPlanExpiredLock, type PlanTier } from "@/lib/plan"
import { Button } from "@/components/ui/button"
import { PRIVATE_ROBOTS } from "@/lib/seo"
import { getSeatUsage } from "@/lib/rbac"
import { getReferralDiscountBps } from "@/lib/billing/referral-discount"

export const metadata = { title: "Siparişi Tamamla", robots: PRIVATE_ROBOTS }

const HAVALE = getHavaleInstructions()

// Kasıtlı olarak (app) route grubunun dışında: (app)/layout.tsx'in sidebar/header/banner
// çerçevesinden ve erişim kilidinden (deneme bitti vb.) bağımsız, tam ekran bir satın alma
// akışı. Kilitli bir workshop da paketini yükseltebilsin diye bu sayfa erişim gate'ine takılmaz.
export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ tier?: string | string[]; cycle?: string | string[] }>
}) {
  // #1231: kapalı/bayat şube oturumu burada çıkmaz bir hata ekranında kalmaz;
  // (app) layout'unun kurtarmasına (`planClosedSessionRecovery`) devredilir.
  const { user, workshop } = await getAppData().catch(redirectClosedBranchToRecovery)
  const sp = await searchParams
  // Satışta tek paket var (#782): `?tier=` ne gelirse gelsin Servis Paketi
  // satılır; eski bağlantılar (`?tier=premium`) kırılmaz.
  const explicitCycle = sp.cycle === "yearly" || sp.cycle === "monthly" ? sp.cycle : null
  const cycle = explicitCycle ?? "monthly"
  const ownedTier = workshop?.subscriptionStatus === "active" ? (workshop.planTier as PlanTier) : null
  // Yenilemede tahsil edilecek satın alınmış ek özellikler yalnız hesap atölyesinde (#1049).
  const billingAccount = workshop ? await resolveBillingAccount(workshop) : null
  const renewal =
    workshop && billingAccount?.isAccountWorkshop
      ? effectiveRenewalAddonInputs(workshop)
      : { keys: [], paidBranchSlots: 0 }
  // #1053: açık ücretli dönemi olmayan hesap paketle birlikte ek özellik seçebilir.
  // Yalnız oturumdaki hesap atölyesi; şubede boş.
  const offerableAddonKeys =
    workshop && billingAccount?.isAccountWorkshop
      ? offerableFirstPurchaseAddonKeys({
          isAccountWorkshop: true,
          subscriptionStatus: workshop.subscriptionStatus,
          currentPeriodEnd: workshop.currentPeriodEnd,
          addons: workshop.addons,
          paidAddons: workshop.paidAddons,
          addonCancellations: workshop.addonCancellations,
          now: new Date(),
        })
      : []
  // #1121: aynı kural ek şube hakkı için; seçilen adedi sunucu yeniden doğrular.
  const maxFirstPurchaseBranchSlots =
    workshop && billingAccount?.isAccountWorkshop
      ? evaluateFirstPurchaseBranchSlots({
          isAccountWorkshop: true,
          periodOpen: isAddonPeriodOpen(workshop, new Date()),
          extraBranchSlots: workshop.extraBranchSlots,
          requested: 0,
        }).max
      : 0
  const trialAddonKeys = workshop ? trialOpenAddonKeys(offerableAddonKeys, getPlanState(workshop)) : []
  const seatUsage = workshop ? await getSeatUsage(workshop.id) : null
  // Dönem verildiyse (kilit yüzeyi, e-posta, yenileme bağlantısı) doğrudan fatura
  // adımına atla. Aynı paketin yenilenmesi kasıtlı olarak mümkündür
  // (bkz. deriveBillingOrderType → "renewal").
  const skipPackageStep = explicitCycle !== null

  // createBillingOrder da aynı kuralı sunucu tarafında zorunlu kılar; bu yalnızca
  // sihirbazın 3 adımını doldurup sonda reddedilmek yerine erken ve net bir mesaj verir.
  const pendingOrders = workshop
    ? await prisma.billingOrder.findMany({
        where: { workshopId: workshop.id, status: "pending_payment" },
        orderBy: { createdAt: "desc" },
        include: { paymentTransactions: { select: { status: true } } },
      })
    : []
  // Dönemi bitmiş ek özellik siparişi paket yenilemeyi kilitlemez; createBillingOrder iptal eder (#829).
  const pendingOrder =
    pendingOrders.find(
      (o) => !isReleasableExpiredAddonOrder(o, workshop?.currentPeriodEnd ?? null, o.paymentTransactions, new Date()),
    ) ?? null

  // Planı bitmiş (paywall'a takılmış) workshop'lar /settings/billing'e YÖNLENDİRİLEMEZ:
  // /settings/billing (app) grubunda olduğu için layout onları anında çıkışa atar ve
  // login → /checkout → /settings/billing → çıkış sonsuz döngüsü oluşur. Onlara bekleyen
  // siparişi bu sayfada, satın alma sihirbazının yerine gösteriyoruz.
  const planLocked = workshop ? isPlanExpiredLock(getPlanState(workshop).lockReason) : false

  // Paket hesaba aittir (#1050): şubeden satın alma yerine ana şubeye yönlendir.
  // Bu sayfa (app) dışında olduğu için kilitli şube /checkout'a geldiğinde döngü oluşmaz.
  // Dönemi bitmiş şubede hesap aktifse (#1096) bu ekran bekleyen sipariş ekranından önce gelir.
  let branchNotice: React.ReactNode = null
  if (workshop && billingAccount && !billingAccount.isAccountWorkshop) {
    const [accountWorkshop, accountMembership] = await Promise.all([
      prisma.workshop.findUnique({
        where: { id: billingAccount.accountWorkshopId },
        select: {
          name: true,
          planTier: true,
          subscriptionStatus: true,
          approvalStatus: true,
          trialEndsAt: true,
          currentPeriodEnd: true,
          liteFreeGrantedAt: true,
        },
      }),
      findActiveMembership(user.id, billingAccount.accountWorkshopId),
    ])
    const branchLapsed = isBranchLapsedUnderActiveAccount({
      isAccountWorkshop: false,
      branch: workshop,
      account: accountWorkshop,
    })
    branchNotice = (
      <main className="min-h-[100dvh] bg-background">
        <BranchCheckoutNotice
          accountName={accountWorkshop?.name ?? null}
          accountWorkshopId={billingAccount.accountWorkshopId}
          canSwitch={Boolean(accountMembership)}
          branchLapsed={branchLapsed}
          branchName={workshop.name}
        />
      </main>
    )
    if (branchLapsed) {
      // Hesap aktifken kaymış şube kendiliğinden onarılır (#1108); taklit asla yazmaz.
      if (!user.impersonatorAdminId && (await healBranchLapse(workshop.id, { actorUserId: user.id, source: "checkout" }))) {
        redirect("/dashboard")
      }
      return branchNotice
    }
  }

  if (pendingOrder && planLocked) {
    const described = describeBillingOrder(pendingOrder)
    const isCard = pendingOrder.method === "card"
    return (
      <main className="min-h-[100dvh] bg-background flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-xl border bg-card p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <Clock className="size-5 text-warning-strong shrink-0 mt-0.5" />
            <div className="text-sm">
              <h1 className="text-lg font-semibold text-foreground">
                {isCard ? "Kart ödemenizi tamamlayın" : "Bekleyen bir ödemeniz var"}
              </h1>
              <p className="text-muted-foreground mt-1">
                {described.title} ({described.cycleLabel}) ·{" "}
                {formatMinor(pendingOrder.amountMinor)}
              </p>
              {isCard ? (
                <p className="text-muted-foreground mt-2">
                  Başlattığınız kart ödemesi henüz tamamlanmadı. Yeni bir talep oluşturabilmek için
                  önce bu ödemeyi tamamlayın.
                </p>
              ) : (
                <p className="text-muted-foreground mt-2">
                  Ödemenizi yaptıysanız, teyit edilince {pendingOrderActivationSubject(pendingOrder)} aktifleşecek. Onay
                  beklerken yeni bir talep oluşturamazsınız.
                </p>
              )}
            </div>
          </div>
          {!isCard && (
            <div className="mt-4">
              <HavaleDetails havale={HAVALE} reference={pendingOrder.reference} amountMinor={pendingOrder.amountMinor} />
            </div>
          )}
          {isCard && (
            <Button variant="foreground" asChild size="lg" className="mt-5 w-full">
              <Link href={`/payment/result?ref=${encodeURIComponent(pendingOrder.reference)}`}>
                Ödemeye devam et
              </Link>
            </Button>
          )}
        </div>
      </main>
    )
  }

  // Ayrı, bağlamsız bir "kilitli" sayfada bırakmak yerine /settings/billing'e yönlendirip
  // orada bir AlertDialog ile bilgilendiriyoruz (bkz. PendingOrderAlert).
  // Yalnız sayfa yeniden açılınca çalışmalı; sipariş action'ı bu rotayı yeniden çizdirmez
  // (#1312, src/lib/billing/checkout-done-panel-contract.test.ts).
  if (pendingOrder) {
    redirect("/settings/billing?pendingBlocked=1")
  }

  if (branchNotice) return branchNotice

  return (
    <main className="min-h-[100dvh] bg-background">
      <PurchaseWizard
        initialCycle={cycle}
        initialStep={skipPackageStep ? 1 : 0}
        ownedTier={ownedTier}
        havale={HAVALE}
        defaultInvoiceTitle={workshop?.invoiceTitle || workshop?.name || ""}
        seatUsage={seatUsage ?? undefined}
        extraSeats={workshop?.extraSeats ?? 0}
        referralDiscountBps={workshop ? getReferralDiscountBps(workshop) : 0}
        paidAddonKeys={renewal.keys}
        paidBranchSlots={renewal.paidBranchSlots}
        offerableAddonKeys={offerableAddonKeys}
        trialOpenAddonKeys={trialAddonKeys}
        maxBranchSlots={maxFirstPurchaseBranchSlots}
        planLocked={planLocked}
      />
    </main>
  )
}
