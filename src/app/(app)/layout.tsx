import type { Metadata } from "next"
import Link from "next/link"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { getEnabledFeatures, getPlanState, isPlanExpiredLock } from "@/lib/plan"
import { getPlanPackage } from "@/lib/plans-catalog"
import { getBranchLapse, healBranchLapse } from "@/lib/billing/branch-lapse-context"
import { branchHealRedirectTarget, branchLapseRedirectTarget } from "@/lib/billing/branch-lapse"
import { resolveBillingAccount } from "@/lib/billing/account"
import { getSidebarPlanStatus } from "@/lib/billing/sidebar-plan-status"
import { isTechnicianRestrictedRole } from "@/lib/technician-route-access"
import {
  LOGOUT_REASON_PARAM,
  SESSION_BRANCH_CLOSED_REASON,
  SESSION_INACTIVE_REASON,
  SESSION_INVALID_REASON,
} from "@/lib/session-recovery"
import { getAppHomeRoute } from "@/lib/technician-route-access"
import { PATHNAME_HEADER, technicianGateRedirect } from "@/lib/technician-route-gate"
import { planClosedSessionRecovery } from "@/lib/branches/closed-session"
import { BranchClosedScreen, type BranchClosedTarget } from "@/components/branches/branch-closed-screen"
import { BranchClosedNotice } from "@/components/branches/branch-closed-notice"
import { UserInactiveScreen } from "@/components/layout/user-inactive-screen"
import { PlanLocked } from "@/components/billing/plan-locked"
import { ForcePasswordChange } from "@/components/auth/force-password-change"
import { AppShellChrome } from "@/components/layout/app-shell"
import { ImpersonationBanner } from "@/components/layout/impersonation-banner"
import { VersionUpdateNotice } from "@/components/layout/version-update-notice"
import { getBuildSignature } from "@/lib/build-signature"
import { FIRST_ONBOARDING_PATH } from "@/lib/onboarding-steps"
import { isOnboardingCompleted, isOnboardingPending } from "@/lib/validations/onboarding"
import { canCreateBranch, listUserMemberships } from "@/lib/membership"
import { PRIVATE_ROBOTS, TITLE_TEMPLATE } from "@/lib/seo"

export const metadata: Metadata = {
  title: { default: "İş Yeri Paneli", template: TITLE_TEMPLATE },
  description: "Araç kabul, hasar kaydı ve müşteri onayı yönetimi",
  robots: PRIVATE_ROBOTS,
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Effective identity — under impersonation this resolves to the target tenant.
  // Oturum çerezi geçerli imzalı olduğu hâlde karşılığı çözülemiyorsa (silinmiş
  // kullanıcı, yerelde yeniden seed, elle veri işlemi) düz `/login` yönlendirmesi
  // SONSUZ DÖNGÜ yapar: middleware çerezi görüp bizi /dashboard'a geri yollar.
  // `reason` parametresi middleware'e çerezi imha etmesini söyler.
  const user = await getCurrentUser()
  if (user && !user.isActive) {
    // Pasif hesabın şubesi de kapatılmışsa neden bellidir (#1210). Taklitte kurucu
    // oturumu çıkışa gönderilmez: bant + salt-okunur bilgi.
    const home = await prisma.workshop.findUnique({
      where: { id: user.workshopId },
      select: { name: true, closedAt: true },
    })
    const inactivePlan = planClosedSessionRecovery({
      isActive: false,
      impersonating: Boolean(user.impersonatorAdminId),
      effectiveWorkshopId: user.workshopId,
      effectiveRole: user.role,
      effectiveClosed: Boolean(home?.closedAt),
      staleSessionClosed: false,
      openMemberships: [],
    })
    if (inactivePlan.kind === "readonly") {
      return (
        <>
          <ImpersonationBanner workshopName={home?.name ?? ""} />
          <BranchClosedScreen mode="readonly" />
        </>
      )
    }
    if (inactivePlan.kind === "logout") {
      redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_BRANCH_CLOSED_REASON}`)
    }
    // Şubesi açık pasif kullanıcı (#1230): taklitte yönetici oturumu çıkışa gönderilmez
    // (bant + bilgi ekranı); gerçek kullanıcı "devre dışı" gerekçesiyle çıkarılır.
    if (user.impersonatorAdminId) {
      return (
        <>
          <ImpersonationBanner workshopName={home?.name ?? ""} />
          <UserInactiveScreen />
        </>
      )
    }
    redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_INACTIVE_REASON}`)
  }
  if (!user) {
    redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_INVALID_REASON}`)
  }
  // BAK-96 — ayrı bir çağrı YOK: etkin kimlik zaten overlay'den çözüldü ve orada
  // iptal kontrolü yapıldı. Buradan tekrar sormak hem ikinci bir DB isteği hem de
  // iptalden habersiz (çerez-only) ikinci bir doğruluk kaynağı olurdu.
  const impersonation = Boolean(user.impersonatorAdminId)

  const workshop = await prisma.workshop.findUnique({
    where: { id: user.workshopId },
    select: {
      id: true,
      name: true,
      city: true,
      closedAt: true,
      planTier: true,
      subscriptionStatus: true,
      approvalStatus: true,
      trialEndsAt: true,
      liteFreeGrantedAt: true,
      currentPeriodEnd: true,
      requestedPlanTier: true,
      addons: true,
      kind: true,
      organizationId: true,
      onboardingProfile: true,
    },
  })
  if (!workshop) {
    redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_INVALID_REASON}`)
  }
  if (workshop.kind === "internal") {
    redirect("/admin/sales")
  }

  // Teknisyen rota kapısı veritabanı rolüyle (#1490): çerezdeki `session.role` 7 gün
  // bayat kalabilir (rolü düşürülen müdür ofis sayfalarını açabilirdi). Middleware
  // çerez kapısını hızlı yol olarak sürdürür; asıl karar burada. Yol başlığını
  // middleware her istekte kendisi yazar.
  const technicianRedirect = technicianGateRedirect({
    dbRole: user.role,
    impersonating: impersonation,
    pathname: (await headers()).get(PATHNAME_HEADER),
  })
  if (technicianRedirect) redirect(technicianRedirect)

  // Kapalı şubede kalmış oturum (#1210): `getCurrentUser` kapalı şubeyi sessizce ev
  // atölyesine düşürür, bu yüzden kapalılık burada çözülür. Yumuşak gezinmede layout
  // yeniden render olmaz; o yol `(app)/error.tsx`'te (BRANCH_CLOSED_DIGEST) kurtarılır.
  const membershipRows = await listUserMemberships(user.id)
  const recovery = planClosedSessionRecovery({
    isActive: user.isActive,
    impersonating: impersonation,
    effectiveWorkshopId: workshop.id,
    effectiveRole: user.role,
    effectiveClosed: Boolean(workshop.closedAt),
    staleSessionClosed: Boolean(user.staleClosedSession),
    openMemberships: membershipRows.map((row) => ({ workshopId: row.workshopId, role: row.role })),
  })
  if (recovery.kind === "readonly") {
    // Taklit oturumu değiştirilmez: kurucu bandı ve salt-okunur bilgi.
    return (
      <>
        <ImpersonationBanner workshopName={workshop.name} />
        <BranchClosedScreen mode="readonly" />
      </>
    )
  }
  if (recovery.kind === "logout") {
    redirect(`/login?${LOGOUT_REASON_PARAM}=${SESSION_BRANCH_CLOSED_REASON}`)
  }
  if (recovery.kind === "auto" || recovery.kind === "pick") {
    const targets: BranchClosedTarget[] = membershipRows.map((row) => ({
      workshopId: row.workshopId,
      name: row.workshop.name,
      city: row.workshop.city,
      home: getAppHomeRoute(row.role),
    }))
    const shown =
      recovery.kind === "auto" ? targets.filter((t) => t.workshopId === recovery.workshopId) : targets
    if (recovery.kind === "auto" && shown.length === 0) {
      shown.push({
        workshopId: workshop.id,
        name: workshop.name,
        city: workshop.city,
        home: getAppHomeRoute(recovery.role),
      })
    }
    return <BranchClosedScreen mode={recovery.kind} targets={shown} />
  }

  const plan = getPlanState(workshop)
  const isTechnicianRole = isTechnicianRestrictedRole(user.role)
  const sidebarPlanStatus = isTechnicianRole
    ? null
    : getSidebarPlanStatus(plan, getPlanPackage(plan.tier)?.name ?? plan.tier)

  // Paywall: deneme/abonelik süresi bitmiş bir oturum uygulamayı hiç göremez.
  // Login'e atıyoruz; `?expired=` gören middleware oturum cookie'sini siler
  // (Server Component'te cookie yazılamaz) ve girişten sonra kullanıcı /checkout'a
  // düşer (bkz. lib/auth-login.ts + api/auth/login/route.ts).
  // İSTİSNA — impersonation: bu yönlendirme KURUCUNUN oturumunu kapatırdı, o yüzden
  // kilitli tenant'ı incelerken aşağıdaki salt-okunur mod korunur.
  // İSTİSNA — şube (#1096): şubenin kendi dönemi bitmiş ama hesap (ana şube)
  // erişimdeyse çıkış yapmak çıkmaz yaratır (şubeden satın alma yok); doğrudan
  // /checkout'taki şube bilgilendirmesine gidilir (oturum açık kalır, /checkout
  // (app) dışındadır, döngü oluşmaz). Teknisyen rolleri /checkout'a giremez
  // (middleware geri atar); onlar şubeye özel bildirimle çıkışa gider.
  if (isPlanExpiredLock(plan.lockReason) && !impersonation) {
    const lapse = await getBranchLapse(workshop.id)
    // Hesap aktifken kaymış şube kendiliğinden onarılır (#1108); sayfa ile layout
    // paralel render olduğundan devam etmeden rol ana sayfasına yönlendirilir.
    if (
      lapse.lapsedUnderActiveAccount &&
      (await healBranchLapse(workshop.id, { actorUserId: user.id, source: "app_layout" }))
    ) {
      redirect(branchHealRedirectTarget({ isTechnicianRole }))
    }
    redirect(
      branchLapseRedirectTarget({
        lapsed: lapse.lapsedUnderActiveAccount,
        isTechnicianRole,
        lockReason: plan.lockReason,
      }),
    )
  }

  const cookieStore = await cookies()
  const initialSidebarCollapsed = cookieStore.get("sidebar-state")?.value === "collapsed"

  // Kapısı olan menü satırları için (BAK-60: BakımX Siparişleri). Kapı SUNUCUDA
  // çözülür; istemciye yalnız "açık olanlar" listesi iner, kapının nasıl
  // hesaplandığı değil.
  // Paket + atölye bazında açılmış ek özellikler (#827).
  const enabledFeatures = getEnabledFeatures(workshop)

  const workspaceMemberships =
    membershipRows.length > 0
      ? membershipRows.map((row) => ({ ...row.workshop, role: row.role }))
      : [
          {
            id: workshop.id,
            name: workshop.name,
            city: workshop.city,
            loginCode: "",
            organizationId: null,
            planTier: workshop.planTier,
            logoUrl: null,
            role: user.role,
            teamPermissions: user.teamPermissions,
          },
        ]
  const workspaceSwitcher = {
    currentWorkshopId: user.workshopId,
    memberships: workspaceMemberships,
    canCreateBranch: canCreateBranch({ ...workshop, role: user.role }),
  }

  // Full-screen lock: only the approval gate (pending/rejected) blocks the whole
  // app now. Plan-expiry reasons drop to read-only mode below (data visible,
  // writes blocked server-side, persistent banner). Keep the impersonation
  // banner so the founder can always exit.
  if (!plan.hasAccess && (plan.lockReason === "pending" || plan.lockReason === "rejected")) {
    const pendingOrder = await prisma.billingOrder.findFirst({
      where: { workshopId: user.workshopId, status: "pending_payment" },
      select: { id: true },
    })
    return (
      <>
        {impersonation && <ImpersonationBanner workshopName={workshop.name} />}
        <PlanLocked
          reason={plan.lockReason}
          workshopName={workshop.name}
          hasPendingOrder={!!pendingOrder}
        />
      </>
    )
  }

  // Geçici şifre kapısı (BAK-37). Plan kilidinden SONRA gelir — sıralama
  // `requireWritableWorkshop` ile aynı: önce plan, sonra şifre. Kapı burada tek
  // bir yerde durur (plan kilidi kalıbı), tek tek sayfalara serpiştirilmez.
  // Kurucu impersonation'ı muaf: kilitli hesabı inceleyen kurucudan başkasının
  // şifresini belirlemesi istenemez.
  if (user.mustChangePassword && !impersonation) {
    return (
      <ForcePasswordChange
        displayName={[user.firstName, user.lastName].filter(Boolean).join(" ")}
      />
    )
  }

  const requiresOnboarding = user.role === "owner" && !impersonation &&
    isOnboardingPending(workshop.onboardingProfile)
  if (requiresOnboarding) redirect(FIRST_ONBOARDING_PATH)

  // Post-wizard product tour: owners who finished onboarding and have not dismissed it yet.
  const showDashboardTour =
    user.role === "owner" &&
    !impersonation &&
    !user.dashboardTourCompletedAt &&
    isOnboardingCompleted(workshop.onboardingProfile)

  // Salt-okunur bant: buraya artık yalnızca kurucu impersonation'ı düşebilir —
  // gerçek kullanıcı yukarıda çıkışa yönlendirildi. Kurucu kilitli tenant'ı
  // inceleyebilsin diye veri görünür kalır; yazma işlemleri sunucu tarafında
  // (requireWritableWorkshop / assertWriteAccess) zaten bloklu.
  const readOnlyLocked = !plan.canWrite
  const readOnlyMessage =
    plan.lockReason === "trial_expired"
      ? "Bu iş yerinin deneme süresi doldu — plan kilidi nedeniyle salt-okunur."
      : "Bu iş yerinin aboneliği sona erdi — plan kilidi nedeniyle salt-okunur."

  // Şubede paket yönetimi yok (#1097): yakın bitiş bandı yalnız bilgi verir.
  const showExpiryBanner =
    !readOnlyLocked && !plan.isTrialing && plan.subscriptionDaysLeft != null && plan.subscriptionDaysLeft <= 7
  const onBranch =
    showExpiryBanner && !isTechnicianRole
      ? !(await resolveBillingAccount(workshop)).isAccountWorkshop
      : false

  return (
    // `data-impersonating`: taklit bandı (telefonda 48px, md+ 40px; yapışkan) kabuğun yapışkan
    // ofsetine girer — üst bar, çipler ve ray bandın altında kalmaz (#913).
    <div className="min-h-screen bg-background flex flex-col" data-impersonating={impersonation ? "" : undefined}>
      {/* Bu belgeyi render eden build'in imzası — açık sekme eskidiğinde
          engellemeyen "yenile" bildirimi için (bkz. version-update-notice.tsx). */}
      <VersionUpdateNotice loadedSignature={getBuildSignature()} />
      {impersonation && <ImpersonationBanner workshopName={workshop.name} />}
      {readOnlyLocked && (
        <div className="bg-destructive text-destructive-foreground text-xs sm:text-sm px-4 py-2 text-center">
          {readOnlyMessage}
        </div>
      )}
      {/* lg+ yapışkan. Taklitte bandın (lg+ 40px) altına yapışır ve onun altında
          katmanlanır; üst bar ikisinin altında (`--app-imp-h` + `--app-banner-h`, #913). */}
      {!readOnlyLocked && plan.isTrialing && plan.trialDaysLeft != null && (
        <div className={`flex h-8 items-center justify-center bg-primary px-4 text-center text-sm font-medium leading-5 tracking-[-0.07px] text-primary-foreground lg:sticky ${impersonation ? "lg:top-10 lg:z-40" : "lg:top-0 lg:z-50"}`}>
          Deneme sürenizin bitmesine{" "}
          <span className="font-semibold">{plan.trialDaysLeft} iş günü</span> kaldı.{" "}
          {!isTechnicianRole && <Link href="/settings/plans" className="font-semibold underline underline-offset-2">Paketleri incele</Link>}
        </div>
      )}
      {showExpiryBanner && (
        <div className={`bg-warning/10 text-warning-strong text-xs sm:text-sm px-4 py-2 text-center ${isTechnicianRole ? "" : "lg:hidden"}`}>
          Aboneliğinizin bitmesine{" "}
          <span className="font-semibold">{plan.subscriptionDaysLeft} gün</span> kaldı.{onBranch ? " Yenileme ana şubeden yapılır." : ""}{" "}
          {!isTechnicianRole && <Link href="/settings/billing" className="font-semibold underline underline-offset-2">{onBranch ? "Paket bilgisi" : "Paketi yönet"}</Link>}
        </div>
      )}
      <div className="flex-1">
        <AppShellChrome
          initialSidebarCollapsed={initialSidebarCollapsed}
          enabledFeatures={enabledFeatures}
          showDashboardTour={showDashboardTour}
          planStatus={sidebarPlanStatus}
          workspace={workspaceSwitcher}
          topBannerVisible={!readOnlyLocked && plan.isTrialing && plan.trialDaysLeft != null}
          userIdentity={{
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            username: user.username,
            role: user.role,
            teamPermissions: user.teamPermissions,
          }}
        >
          <BranchClosedNotice />
          {children}
        </AppShellChrome>
      </div>
      <div className="border-t py-3 px-4 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} BakimX · Tüm hakları saklıdır · v{process.env.NEXT_PUBLIC_APP_VERSION}
      </div>
    </div>
  )
}
