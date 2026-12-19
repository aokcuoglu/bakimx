"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { isSidebarlessRoute } from "@/lib/sidebarless-route"
import { cn } from "@/lib/utils"
import { BrandLogo } from "@/components/shared/brand-logo"
import { CreateBranchWizard } from "@/components/branches/create-branch-wizard"
import { GlobalSearch, type SearchDestination } from "@/components/layout/global-search-box"
import {
  WorkspaceSwitcher,
  type WorkspaceSwitcherItem,
} from "@/components/layout/workspace-switcher"
import { SettingsNav } from "@/components/settings/settings-nav"
import { SettingsTrail, SettingsTrailProvider } from "@/components/settings/settings-trail"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import shellStyles from "@/components/layout/app-shell.module.css"
import { DashboardProductTour } from "@/components/dashboard/dashboard-product-tour"
import { ACCOUNT_SETTINGS_ITEMS, SETTINGS_NAV_GROUPS, isSettingsPath, matchesSettingsNavItem } from "@/lib/settings-nav"
import { isTechnicianRestrictedRole } from "@/lib/technician-route-access"
import { actorCan, type Permission } from "@/lib/roles"
import { TechnicianNotificationsBell } from "@/components/technician/technician-notifications-bell"
import type { GatedFeature } from "@/lib/plan"
import { NAV_GROUPS, filterNavGroupsByPermission, type NavGroup, type NavItem } from "@/lib/navigation/app-nav"
import { hasPageHeader } from "@/lib/navigation/page-headers"
import { AddonAccessProvider } from "@/components/billing/addon-access"
import { PageFrame, PageHeaderAccessContext } from "@/components/layout/page-header"
import { ScrollToTopOnNavigate } from "@/components/layout/scroll-to-top-on-navigate"
import { lockedFeatureLabels } from "@/lib/feature-catalog"
import { LockedBadgeText } from "@/components/billing/locked-badge-text"
import type { SidebarPlanStatus } from "@/lib/billing/sidebar-plan-status"
import type { UserRole } from "@prisma/client"
import {
  LogOut,
  Bell,
  CalendarClock,
  ChevronRight,
  ChevronDown,
  HardHat,
  ArrowLeft,
  UserCircle,
  UserRoundPlus,
  Search,
  LockKeyhole,
} from "lucide-react"
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import {
  Sidebar,
  SidebarContent as SidebarContentSlot,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"

export type UserIdentity = {
  firstName: string | null
  lastName: string | null
  email: string | null
  username: string | null
  role: UserRole
  teamPermissions?: Permission[] | null
}

const COMING_SOON_PREFIXES: string[] = []

/** Stable product-tour anchors for primary sidebar destinations. */
const NAV_TOUR_ATTR: Partial<Record<string, string>> = {
  "/dashboard": "nav-dashboard",
  "/orders": "nav-orders",
  "/customers": "nav-customers",
}

const APP_NAV_TEXT = "h-7 text-sm leading-5 font-medium tracking-[-0.005em]"

// These pages already introduce themselves in their content. The mobile bar
// keeps the brand mark there; list and utility pages use the bar for context.
const MOBILE_CONTENT_HEADING_PATHS = new Set(["/orders/new"])

// Cmd/Ctrl+B (ui/sidebar.tsx) sidebar'sız rotalarda <lg'de de kapalı Sheet'i açabilir;
// kiosk klavyesiz kullanıldığı için bilinçli olarak kabul edildi.
// Masaüstünde (lg+) üst bar yoktur: sayfa başlığı içerikte durur. Bar yalnız
// sidebar kapalıyken açma düğmesi için, mobil/tablette (<lg) menü düğmesi ve
// logo için, sidebar'sız teknisyen ekranlarında (<lg) hesap/çıkış için kalır.

// Menü sayfası olmadığı hâlde görünür başlığı yalnız bardaydı.
const BAR_TITLE_ONLY_PATHS = new Set(["/cashbox/payments/new", "/customers/balances"])

/** Mobilde sheet (ve içindeki açıcı) kalkınca odağın döneceği kalıcı öğe: üst bardaki menü düğmesi. */
function headerMenuTrigger() {
  return document.querySelector<HTMLElement>('[data-slot="sidebar-inset"] [data-sidebar="trigger"]')
}

/**
 * Kayıtlı sayfalarda başlığı `PageFrame` çizer; burası yalnız kayıtsız yollar
 * için: çubuk-başlıklı yollar masaüstünde görünür başlık alır, kalanı yalnız
 * ekran okuyucuya h1 verir.
 */
function desktopTitleMode(pathname: string): "visible" | "sr-only" {
  return BAR_TITLE_ONLY_PATHS.has(pathname) ? "visible" : "sr-only"
}

function isComingSoon(pathname: string): boolean {
  return COMING_SOON_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

type PageHeaderState = {
  pageTitle?: string
  showGlobalSearch?: boolean
}

const SetPageHeaderContext = createContext<(state: PageHeaderState) => void>(() => {})

const CONSTRAINED_WIDTH_CLASS = "max-w-3xl"
const WIDE_WIDTH_CLASS = "max-w-5xl"

export function AppShell({
  children,
  pageTitle,
  subtitle,
  recordTitle,
  showGlobalSearch = true,
  constrained = false,
  wide = false,
}: {
  children: React.ReactNode
  workshopName?: string
  pageTitle?: string
  subtitle?: React.ReactNode
  /** Alt sayfa (#855): kaydın adı — başlık ve son breadcrumb halkası. */
  recordTitle?: string
  showGlobalSearch?: boolean
  constrained?: boolean
  wide?: boolean
}) {
  const setPageHeader = useContext(SetPageHeaderContext)
  const pathname = usePathname()
  useEffect(() => {
    setPageHeader({ pageTitle, showGlobalSearch })
  }, [setPageHeader, pageTitle, showGlobalSearch])
  if (isSettingsPath(pathname)) {
    return (
      <SettingsTrailProvider>
        <div data-settings-content className="mx-auto w-full min-w-0 max-w-3xl pt-6 sm:pt-12">
          <SettingsTrail />
          {children}
        </div>
      </SettingsTrailProvider>
    )
  }
  const inner = (body: React.ReactNode) => {
    if (wide) return <div className={WIDE_WIDTH_CLASS}>{body}</div>
    if (constrained) return <div className={CONSTRAINED_WIDTH_CLASS}>{body}</div>
    return <>{body}</>
  }
  if (hasPageHeader(pathname)) {
    return <PageFrame subtitle={subtitle} recordTitle={recordTitle}>{inner(children)}</PageFrame>
  }
  const titleMode = pageTitle ? desktopTitleMode(pathname) : "none"
  // Yalnız masaüstünde (lg+) çizilir; altında başlık bardadır.
  const desktopTitle = titleMode === "none" ? null : (
    // cn() değil: tailwind-merge özel `text-page-title`ı renk sınıfı sanıp
    // `text-foreground` lehine siler.
    <h1 className={titleMode === "visible" ? "hidden text-page-title text-foreground lg:mb-6 lg:block" : "sr-only hidden lg:block"}>
      {pageTitle}
    </h1>
  )
  return inner(<>{desktopTitle}{children}</>)
}

export type WorkspaceSwitcherProps = {
  currentWorkshopId: string
  memberships: WorkspaceSwitcherItem[]
  canCreateBranch: boolean
}

export function AppShellChrome({
  children,
  initialSidebarCollapsed = false,
  enabledFeatures = [],
  userIdentity,
  showDashboardTour = false,
  planStatus,
  workspace,
  topBannerVisible = false,
}: {
  children: React.ReactNode
  initialSidebarCollapsed?: boolean
  enabledFeatures?: GatedFeature[]
  userIdentity?: UserIdentity
  showDashboardTour?: boolean
  planStatus?: SidebarPlanStatus | null
  workspace?: WorkspaceSwitcherProps | null
  topBannerVisible?: boolean
}) {
  const [pageHeader, setPageHeader] = useState<PageHeaderState>({ showGlobalSearch: true })
  const [searchOpen, setSearchOpen] = useState(false)
  const [branchWizardOpen, setBranchWizardOpen] = useState(false)
  const pathname = usePathname()
  const inSettings = isSettingsPath(pathname)
  const isTechRole = isTechnicianRestrictedRole(userIdentity?.role)
  const primaryNavigation = (isTechRole ? TECHNICIAN_NAV_GROUPS : filterNavGroupsByPermission(NAV_GROUPS, userIdentity))
    .flatMap((group) => group.items.flatMap((item) => [
      item,
      ...(item.children ?? []).map((child) => ({ ...child, feature: child.feature ?? item.feature })),
    ]))
  const settingsNavigation = isTechRole
    ? ACCOUNT_SETTINGS_ITEMS
    : SETTINGS_NAV_GROUPS.flatMap((group) => group.items)
  const visibleSettingsNavigation = settingsNavigation.filter((item) =>
    !item.manageOnly || (userIdentity && actorCan(userIdentity, "settings.manage")))
  const searchNavigation: SearchDestination[] = [...primaryNavigation, ...visibleSettingsNavigation]
  const headerAccess = useMemo(
    () => ({ enabledFeatures, actor: userIdentity ?? null }),
    [enabledFeatures, userIdentity],
  )

  return (
    <SetPageHeaderContext.Provider value={setPageHeader}>
      <SidebarProvider defaultOpen={!initialSidebarCollapsed}>
        <ScrollToTopOnNavigate />
        {/* Sidebar sidebar'sız rotalarda da kurulur: lg+ masaüstü kabı CSS'te
            `hidden lg:block`; <lg'de kapalı bir Sheet'tir ve tetikleyicisi
            (`AppHeader`) o rotalarda çizilmez — hidrasyon sıçraması yok. */}
        <AppSidebar
          enabledFeatures={enabledFeatures}
          userIdentity={userIdentity}
          planStatus={planStatus}
          workspace={workspace}
          showGlobalSearch={pageHeader.showGlobalSearch ?? true}
          topBannerVisible={topBannerVisible}
          onOpenSearch={() => setSearchOpen(true)}
          onCreateBranch={() => setBranchWizardOpen(true)}
        />
        {/* `--app-sticky-top` (app-shell.module.css `.inset`): sayfa içi yapışkan
            öğelerin üst barın, deneme şeridinin ve taklit bandının altında durduğu
            ofset. Üst bar da aynı değişkenlerle yapışır (`shellStyles.bar`). */}
        <SidebarInset
          className={cn("min-h-screen bg-background", shellStyles.inset)}
          data-top-banner={topBannerVisible ? "" : undefined}
        >
          <AppHeader pageHeader={pageHeader} userIdentity={userIdentity} />
          <PageHeaderAccessContext.Provider value={headerAccess}>
            <AddonAccessProvider enabledFeatures={enabledFeatures} role={userIdentity?.role}>
              <main className="flex-1 px-4 py-4 sm:px-6 sm:py-6 lg:pb-8">{children}</main>
            </AddonAccessProvider>
          </PageHeaderAccessContext.Provider>
        </SidebarInset>
        <GlobalSearch
          open={searchOpen}
          onOpenChange={setSearchOpen}
          navigation={searchNavigation}
          enabledFeatures={enabledFeatures}
          role={userIdentity?.role}
        />
        {workspace?.canCreateBranch && !isTechRole ? (
          <CreateBranchWizard
            open={branchWizardOpen}
            onOpenChange={setBranchWizardOpen}
            returnFocusFallback={headerMenuTrigger}
          />
        ) : null}
        {showDashboardTour ? <DashboardProductTour enabled /> : null}
      </SidebarProvider>
    </SetPageHeaderContext.Provider>
  )
}

function AppHeader({
  pageHeader,
  userIdentity,
}: {
  pageHeader: PageHeaderState
  userIdentity?: UserIdentity
}) {
  const { pageTitle } = pageHeader
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const navItem = [...NAV_GROUPS, ...TECHNICIAN_NAV_GROUPS]
    .flatMap((group) => group.items.flatMap((item) => [item, ...(item.children ?? [])]))
    .find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
  const settingsNavItem = SETTINGS_NAV_GROUPS
    .flatMap((group) => group.items)
    .find((item) => matchesSettingsNavItem(item, pathname))
  const headerTitle = pageTitle || navItem?.label || (isSettingsPath(pathname) ? "Ayarlar" : undefined)
  const HeaderIcon = settingsNavItem?.icon ?? navItem?.icon
  const isTechRole = isTechnicianRestrictedRole(userIdentity?.role)
  const contentOwnsTitle = hasPageHeader(pathname)
  const showMobileTitle =
    headerTitle && !contentOwnsTitle && !isSettingsPath(pathname) && !MOBILE_CONTENT_HEADING_PATHS.has(pathname)
  // Teknisyen paneli ve oradan açılan akışlar telefonda (<lg) sidebar'sız kiosk
  // görünümüdür (bkz. lib/sidebarless-route.ts); lg+ tam kabuk kalır.
  const sidebarless = isSidebarlessRoute(pathname, searchParams)
  const homeHref = isTechRole ? "/technician" : "/dashboard"
  const { isMobile, state: sidebarState } = useSidebar()

  return (
    <header
      className={cn(
        // Mobil/tablet (<lg) 58px bar + 44px düğme: e-santral "sticky üst bar"
        // ölçüsü (docs/design-pattern-esantral.md §Sticky üst bar). Masaüstünde
        // yalnız sidebar kapalıyken açma düğmesi için kompakt 48px görünür.
        // Yapışma ofseti (deneme şeridi + taklit bandı) `shellStyles.bar`da (#913).
        "sticky z-30 flex h-[58px] items-center border-b border-border bg-background lg:h-12",
        shellStyles.header,
        shellStyles.bar,
        "lg:group-data-[sidebar-state=expanded]/sidebar-wrapper:hidden",
      )}
    >
      <div className="relative flex h-full w-full flex-nowrap items-center gap-2 px-4">
        {/* Sidebar açıkken kontrol menü başlığındadır; kapalıyken burada görünür. */}
        {sidebarless && !contentOwnsTitle ? (
          // Telefon/tablet (<lg) kiosk: menü düğmesi yok, dönüş logodan. Başlığı
          // içerikte olan sayfada ortadaki logo zaten tablette de durur (tek logo).
          <Link href={homeHref} aria-label="BakimX" className="hidden items-center md:flex lg:hidden">
            <BrandLogo variant="icon-light" size="md" priority alt="BakimX" />
          </Link>
        ) : null}
        <SidebarTrigger
          data-tour="sidebar-trigger"
          size="icon"
          className={cn(
            "-ml-2 [&_svg:not([class*='size-'])]:size-[22px] md:[&_svg:not([class*='size-'])]:size-4 lg:group-data-[sidebar-state=expanded]/sidebar-wrapper:hidden",
            sidebarless && "max-lg:hidden",
          )}
        />

        {showMobileTitle ? (
          <h1 className={cn("min-w-0 flex-1 truncate text-sm font-semibold leading-5 tracking-[-0.07px] text-foreground md:hidden", shellStyles.headerTitle)}>
            {headerTitle}
          </h1>
        ) : (
          // Başlığı içerikte olan sayfada barda başlık hiç yazmaz; logo tablette de
          // (md–lg) kalır, yoksa bar tek bir menü düğmesiyle boş görünür.
          <div className={cn("absolute left-1/2 -translate-x-1/2", contentOwnsTitle ? "lg:hidden" : "md:hidden")}>
            <Link href={homeHref} aria-label="BakimX" className="flex items-center">
              <BrandLogo variant="icon-light" size="lg" priority alt="BakimX" />
            </Link>
          </div>
        )}

        {headerTitle && !contentOwnsTitle && (
          // Masaüstünde (lg+) başlık içerikte (AppShell/PageFrame).
          <h1 className={cn("hidden min-w-0 items-center gap-2 truncate text-sm font-semibold leading-5 tracking-[-0.07px] text-foreground md:flex", "lg:hidden", shellStyles.headerTitle)}>
            {HeaderIcon ? <HeaderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
            <span className="truncate">{headerTitle}</span>
          </h1>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          {/* Zil yalnız bar gerçekten görünürken (<lg ya da lg+'da sidebar kapalı) kurulur;
              sidebar açıkken kendi zili menüdedir, ikinci bir yoklama başlamaz. */}
          {isTechRole && (isMobile || sidebarState === "collapsed") ? <TechnicianNotificationsBell /> : null}
          {sidebarless && isTechRole ? <div className="flex items-center gap-1 lg:hidden"><SidebarlessAccountActions /></div> : null}
        </div>
      </div>
    </header>
  )
}

// Sidebar'sız (<lg) ekranda teknisyenin hesap ve çıkış yolu; lg+'da bunlar
// sidebar'dadır, bu yüzden çağrı yerinde `lg:hidden` sarılır.
function SidebarlessAccountActions() {
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings/account" aria-label="Hesap ayarları">
              <UserCircle className="size-[22px] md:size-4" aria-hidden="true" />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Hesap ayarları</TooltipContent>
      </Tooltip>
      <form action="/api/auth/logout" method="POST">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="submit" variant="ghost" size="icon" aria-label="Çıkış Yap">
              <LogOut className="size-[22px] md:size-4" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Çıkış Yap</TooltipContent>
        </Tooltip>
      </form>
    </>
  )
}

function AppSidebar({
  enabledFeatures = [],
  userIdentity,
  planStatus,
  workspace,
  showGlobalSearch,
  topBannerVisible,
  onOpenSearch,
  onCreateBranch,
}: {
  enabledFeatures?: GatedFeature[]
  userIdentity?: UserIdentity
  planStatus?: SidebarPlanStatus | null
  workspace?: WorkspaceSwitcherProps | null
  showGlobalSearch: boolean
  topBannerVisible: boolean
  onOpenSearch: () => void
  onCreateBranch: () => void
}) {
  const pathname = usePathname()
  const isTechRole = isTechnicianRestrictedRole(userIdentity?.role)
  const inSettings = isSettingsPath(pathname)
  const { isMobile, state, setOpenMobile } = useSidebar()

  // Güvenlik ağı: sheet içindeki herhangi bir bağlantı rota değiştirdiğinde
  // mobil sheet açık kalmasın. Üst sağlayıcının durumu render sırasında
  // değiştirilemez (React uyarısı) → efekt; ilk bağlanışta çalışmaz.
  const lastPathname = useRef(pathname)
  useEffect(() => {
    if (lastPathname.current === pathname) return
    lastPathname.current = pathname
    setOpenMobile(false)
  }, [pathname, setOpenMobile])

  const visibleGroups = isTechRole ? TECHNICIAN_NAV_GROUPS : filterNavGroupsByPermission(NAV_GROUPS, userIdentity)

  return (
    <Sidebar collapsible="offcanvas" className={cn(shellStyles.sidebar, topBannerVisible && "lg:top-8! lg:h-[calc(100svh-2rem)]!")}>
      <SidebarHeader className={cn("flex-row items-center border-b border-sidebar-border", inSettings ? "h-[49px] gap-3 px-3 py-0 pr-10" : "gap-1 p-2")}>
        {inSettings ? (
          <>
            <Button variant="ghost" size="icon-sm" asChild className="shrink-0">
              <Link
                href={isTechRole ? "/technician" : "/dashboard"}
                aria-label="Ana menüye dön"
                onClick={() => { if (isMobile) setOpenMobile(false) }}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <span className="min-w-0 truncate text-base font-semibold leading-5 tracking-[-0.01em] text-foreground">Ayarlar</span>
          </>
        ) : (
          <div className="min-w-0 flex-1">
            {workspace && !isTechRole ? (
              <WorkspaceSwitcher
                currentWorkshopId={workspace.currentWorkshopId}
                memberships={workspace.memberships}
                canCreateBranch={workspace.canCreateBranch}
                onCreateBranch={onCreateBranch}
              />
            ) : (
              <Link
                href={isTechRole ? "/technician" : "/dashboard"}
                aria-label="BakimX"
                className="flex size-8 items-center justify-center"
              >
                <BrandLogo variant="icon-light" size="sm" priority alt="BakimX" className="dark:hidden" />
                <BrandLogo variant="icon-dark" size="sm" alt="BakimX" className="hidden dark:block" />
              </Link>
            )}
          </div>
        )}
        {!inSettings ? <SidebarTrigger className="hidden shrink-0 lg:inline-flex" /> : null}
      </SidebarHeader>

      {!inSettings || isTechRole ? (
        <div className="flex items-center gap-1 px-3 py-2 group-data-[collapsible=icon]:hidden">
          {!inSettings && showGlobalSearch ? (
            <div data-tour="global-search" className="min-w-0 flex-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (isMobile) setOpenMobile(false)
                  onOpenSearch()
                }}
                className={cn("w-full justify-start truncate", shellStyles.search)}
                aria-label="Genel arama"
              >
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-left">Ara</span>
                <span className={cn("hidden shrink-0 rounded-sm border border-border px-1 text-[11px] leading-4 text-muted-foreground xl:inline", shellStyles.searchKey)}>⌘ K</span>
              </Button>
            </div>
          ) : null}
          {isTechRole ? (
            // Daraltılmış (offcanvas) sidebar ekran dışıdır; zil o zaman bardadır.
            // Her an tek zil kurulu: ikisi birden iki yoklama demektir.
            !isMobile && state === "expanded" ? <TechnicianNotificationsBell /> : null
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" aria-label="Bildirimler">
                  <Bell className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Bildirimler (yakında)</TooltipContent>
            </Tooltip>
          )}
        </div>
      ) : null}

      <SidebarContentSlot>
        {inSettings ? (
          <SettingsNav enabledFeatures={enabledFeatures} role={userIdentity?.role} teamPermissions={userIdentity?.teamPermissions} />
        ) : (
          visibleGroups.map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => (
                    <NavMenuItem key={item.href} item={item} pathname={pathname} enabledFeatures={enabledFeatures} />
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))
        )}
      </SidebarContentSlot>

      <SidebarFooter className="border-t border-sidebar-border">
        {!inSettings && (isTechRole || !workspace) ? (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="Hesap ayarları"
                isActive={pathname === "/settings/account" || pathname.startsWith("/account")}
                className={APP_NAV_TEXT}
              >
                <Link href="/settings/account">
                  <UserCircle className="size-4" />
                  <span>Hesap ayarları</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <form action="/api/auth/logout" method="POST" className="w-full">
                <SidebarMenuButton type="submit" tooltip="Çıkış Yap" className={APP_NAV_TEXT}>
                  <LogOut className="size-4" />
                  <span>Çıkış Yap</span>
                </SidebarMenuButton>
              </form>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : null}
        {!inSettings && !isTechRole && workspace && (userIdentity?.role === "owner" || userIdentity?.role === "manager") ? (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Üyeleri davet et" className={APP_NAV_TEXT}>
                <Link href="/settings/team?invite=1">
                  <UserRoundPlus className="size-4" />
                  <span>Üyeleri davet et</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : null}
        {planStatus && !inSettings ? (
          <SidebarMenu className="border-t border-sidebar-border pt-2">
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip={`${planStatus.title} · ${planStatus.detail}`} className={cn("h-auto py-1.5 group-data-[collapsible=icon]:size-7!", shellStyles.plan)}>
                <Link href="/settings/plans">
                  <CalendarClock className="size-4" aria-hidden="true" />
                  <span className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                    <span className="block truncate text-sm font-medium leading-5 tracking-[-0.005em]">{planStatus.title}</span>
                    <span className="block truncate text-xs leading-4 text-muted-foreground">{planStatus.detail}</span>
                  </span>
                  <span className={cn("rounded-md border border-sidebar-border px-1.5 py-1 text-[10px] group-data-[collapsible=icon]:hidden", shellStyles.planAction)}>{planStatus.action}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : null}
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  )
}

function NavMenuItem({
  item,
  pathname,
  enabledFeatures,
}: {
  item: NavItem
  pathname: string
  enabledFeatures: GatedFeature[]
}) {
  const Icon = item.icon
  const hasChildren = item.children && item.children.length > 0
  const isParentActive =
    item.href === "/dashboard"
      ? pathname === "/dashboard"
      : pathname === item.href || pathname.startsWith(`${item.href}/`)
  const isAnyChildActive = hasChildren
    ? item.children!.some((c) => pathname === c.href || pathname.startsWith(`${c.href}/`))
    : false
  const isActive = hasChildren ? isAnyChildActive || isParentActive : isParentActive
  const isSoon = isComingSoon(item.href)
  const isLocked = Boolean(item.feature && !enabledFeatures.includes(item.feature))

  const [expanded, setExpanded] = useState(isActive && hasChildren)

  if (!hasChildren) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          isActive={isActive}
          tooltip={isLocked && item.feature ? `${item.label} · ${lockedFeatureLabels(item.feature).description}` : item.label}
          className={cn(APP_NAV_TEXT, isSoon && !isActive && "text-muted-foreground")}
        >
          <Link href={item.href} {...(NAV_TOUR_ATTR[item.href] ? { "data-tour": NAV_TOUR_ATTR[item.href] } : {})}>
            <Icon className="size-4" />
            <span className="flex-1">{item.label}</span>
            {isLocked && (
              <>
                <LockKeyhole className="size-3.5 shrink-0" />
                <Badge variant="secondary" className="h-4 px-1.5 text-[9px] group-data-[collapsible=icon]:hidden">
                  {item.feature && <LockedBadgeText feature={item.feature} />}
                </Badge>
              </>
            )}
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  }

  return (
    <SidebarMenuItem>
      <Collapsible open={expanded} onOpenChange={setExpanded}>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton
            isActive={isActive}
            tooltip={isLocked && item.feature ? `${item.label} · ${lockedFeatureLabels(item.feature).description}` : item.label}
            className={cn(APP_NAV_TEXT, isSoon && !isActive && "text-muted-foreground")}
          >
            <Icon className="size-4" />
            <span className="flex-1">{item.label}</span>
            {isLocked && <LockKeyhole className="size-3.5 shrink-0" />}
            {isLocked && (
              <Badge variant="secondary" className="h-4 px-1.5 text-[9px] group-data-[collapsible=icon]:hidden">
                {item.feature && <LockedBadgeText feature={item.feature} />}
              </Badge>
            )}
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenuSub>
            <SidebarMenuSubItem>
              <SidebarMenuSubButton asChild isActive={pathname === item.href} className="text-sm leading-5 tracking-[-0.005em]">
                <Link href={item.href}>
                  <Icon className="size-3.5" />
                  <span>{item.label} Özeti</span>
                  {isLocked && <LockKeyhole className="size-3" />}
                </Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
            {item.children!.map((child) => {
              const ChildIcon = child.icon
              const isChildActive = pathname === child.href || pathname.startsWith(`${child.href}/`)
              return (
                <SidebarMenuSubItem key={child.href}>
                  <SidebarMenuSubButton asChild isActive={isChildActive}>
                    <Link href={child.href}>
                      <ChildIcon className="size-3.5" />
                      <span>{child.label}</span>
                      {isLocked && <LockKeyhole className="size-3" />}
                    </Link>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              )
            })}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  )
}

const TECHNICIAN_NAV_GROUPS: NavGroup[] = [
  {
    label: "Teknisyen",
    items: [
      { href: "/technician", label: "Teknisyen Paneli", icon: HardHat },
    ],
  },
  {
    label: "Hesap",
    items: [
      { href: "/settings/account", label: "Profil", icon: UserCircle },
    ],
  },
]

export { COMING_SOON_PREFIXES }
