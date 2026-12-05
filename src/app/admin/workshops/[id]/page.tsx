import Link from "next/link"
import { notFound } from "next/navigation"
import { IndefiniteAccessBadge } from "@/app/admin/indefinite-access-badge"
import { isIndefiniteAccess } from "@/lib/admin/manual-plan-activation"
import { ArrowLeft, ChevronLeft, ChevronRight, Handshake } from "lucide-react"
import { can, getAdminContext } from "@/lib/admin"
import { prisma } from "@/lib/db"
import { addonFeaturesFor, describeBillingOrder, isAddonOrderKey } from "@/lib/billing/addon-pricing"
import { resolveBillingAccount } from "@/lib/billing/account"
import { ADDON_OCR_FAIR_USE_LIMIT, ADDON_VIN_LOOKUP_QUOTA, getEffectiveSeatLimit, getPlanState, hasLifetimeLite, normalizeAddons, planLabel } from "@/lib/plan"
import { FEATURE_CATALOG } from "@/lib/feature-catalog"
import { formatMinor } from "@/lib/billing/pricing"
import { cn } from "@/lib/utils"
import { ROLE_LABELS } from "@/lib/roles"
import { Badge } from "@/components/ui/badge"
import { BranchStatusBadge } from "@/app/admin/branch-status-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { WorkshopActions } from "@/app/admin/workshop-actions"
import { ImpersonateButton } from "@/app/admin/impersonate-button"
import { ReopenBranchButton } from "@/app/admin/reopen-branch-button"
import { WorkshopBranches } from "@/app/admin/workshop-branches"
import { getBranchReopenPreview } from "@/lib/branches/reopen-branch-db"
import { BakimxDiscountForm } from "@/app/admin/bakimx-discount-form"
import { WorkshopAddonsForm } from "@/app/admin/workshop-addons-form"
import { WorkshopOcrAllowanceForm } from "@/app/admin/workshop-ocr-allowance-form"
import { WorkshopAddonCancellations } from "@/app/admin/workshop-addon-cancellations"
import { buildAdminAddonCancellationRows } from "@/lib/billing/admin-addon-cancellations"
import { activeOcrExtraScans, countOcrFairUseScans, effectiveOcrFairUseLimit, ocrFairUseWindow } from "@/lib/ocr/fair-use"
import { formatNumber } from "@/lib/format"
import { WorkshopUserActions } from "@/app/admin/workshop-user-actions"
import { DeleteWorkshopButton } from "@/app/admin/delete-workshop-button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { WorkshopActivityTables } from "@/app/admin/workshop-activity-tables"
import { AcquisitionEditor } from "@/app/admin/acquisition-editor"
import { ACQUISITION_SOURCE_LABELS } from "@/lib/acquisition-sources"
import { salesAdvisorDisplayName, salesLeadAdminHref, workshopAdminHref } from "@/lib/sales/links"
import { UsageDateFilter, WorkshopOrderFilters } from "@/app/admin/workshop-detail-filters"
import {
  hasWorkshopOrderFilters,
  normalizeWorkshopOrderPage,
  parseWorkshopDateRange,
  parseWorkshopOrderFilters,
  type WorkshopDetailSearchParams,
  WORKSHOP_ORDER_PAGE_SIZE,
} from "@/lib/admin/workshop-detail-query"
import { formatTrDate, formatTrLongDate } from "@/lib/format-date"

export const metadata = { title: "İş Yeri Detayı · Yönetim" }

export const dynamic = "force-dynamic"

const CYCLE_LABELS: Record<string, string> = { monthly: "Aylık", yearly: "Yıllık" }
const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_payment: "Ödeme bekliyor",
  confirmed: "Teyit edildi",
  cancelled: "İptal",
}
const APPROVAL_LABELS: Record<string, string> = { pending: "Onay bekliyor", approved: "Onaylı", rejected: "Reddedildi" }
const SUB_LABELS: Record<string, string> = { trialing: "Denemede", active: "Aktif", past_due: "Ödeme gecikti", canceled: "İptal" }

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <Card size="sm" className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  )
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value || "—"}</span>
    </div>
  )
}

function pageHref(id: string, searchParams: WorkshopDetailSearchParams, page: number): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) value.forEach((item) => query.append(key, item))
    else if (value) query.set(key, value)
  }
  if (page > 1) query.set("orderPage", String(page))
  else query.delete("orderPage")
  const suffix = query.toString()
  return `/admin/workshops/${id}${suffix ? `?${suffix}` : ""}`
}

export default async function WorkshopDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<WorkshopDetailSearchParams> }) {
  const ctx = await getAdminContext()
  const { id } = await params
  const query = await searchParams
  const usageRange = parseWorkshopDateRange(query.from, query.to)
  const orderFilters = parseWorkshopOrderFilters(query)
  const periodWhere = { workshopId: id, ...(usageRange.range ? { createdAt: usageRange.range } : {}) }
  const billingOrderWhere = {
    workshopId: id,
    ...(orderFilters.range ? { createdAt: orderFilters.range } : {}),
    ...(orderFilters.status ? { status: orderFilters.status } : {}),
    ...(orderFilters.plan ? { planTier: orderFilters.plan } : {}),
    ...(orderFilters.cycle ? { billingCycle: orderFilters.cycle } : {}),
  }

  const workshop = await prisma.workshop.findFirst({
    where: { id, kind: "customer" },
    include: {
      users: { orderBy: { createdAt: "asc" }, include: { platformAdmin: { select: { id: true } } } },
      acquisitionAdvisor: {
        include: { user: { select: { firstName: true, lastName: true, email: true } } },
      },
      referredByWorkshop: { select: { id: true, name: true } },
    },
  })
  if (!workshop) notFound()

  const [customerTotal, vehicleTotal, serviceOrderTotal, appointmentTotal, customerCount, vehicleCount, orderCount, appointmentCount, billingOrderFilteredCount, salesLead, advisors] =
    await Promise.all([
      prisma.customer.count({ where: { workshopId: id } }), prisma.vehicle.count({ where: { workshopId: id } }), prisma.serviceOrder.count({ where: { workshopId: id } }), prisma.appointment.count({ where: { workshopId: id } }),
      prisma.customer.count({ where: periodWhere }), prisma.vehicle.count({ where: periodWhere }), prisma.serviceOrder.count({ where: periodWhere }), prisma.appointment.count({ where: periodWhere }),
      prisma.billingOrder.count({ where: billingOrderWhere }),
      prisma.salesLead.findUnique({ where: { workshopId: id }, select: { id: true } }),
      prisma.salesAdvisor.findMany({ where: { disabledAt: null }, include: { user: { select: { firstName: true, lastName: true, email: true } } }, orderBy: { createdAt: "asc" } }),
    ])

  const orderPage = normalizeWorkshopOrderPage(orderFilters.requestedPage, billingOrderFilteredCount)
  const orderPageCount = Math.max(1, Math.ceil(billingOrderFilteredCount / WORKSHOP_ORDER_PAGE_SIZE))
  const orderFiltersActive = hasWorkshopOrderFilters(orderFilters)
  const orders = await prisma.billingOrder.findMany({
    where: billingOrderWhere,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (orderPage - 1) * WORKSHOP_ORDER_PAGE_SIZE,
    take: WORKSHOP_ORDER_PAGE_SIZE,
  })
  const canManageTeam = can(ctx, "manageWorkshops")
  const canSendReset = can(ctx, "sendPasswordReset")
  const plan = getPlanState(workshop)
  const activeUsers = workshop.users.filter((u) => u.isActive).length
  const seatLimit = getEffectiveSeatLimit(workshop)
  const enabledAddons = normalizeAddons(workshop.addons)
  // Satın alınmış ek özellikler hesap atölyesinde tutulur (#1049); şube sayfası da onu gösterir.
  const billingAccount = await resolveBillingAccount(workshop)
  const accountPaidAddons = billingAccount.isAccountWorkshop
    ? workshop.paidAddons
    : ((await prisma.workshop.findUnique({ where: { id: billingAccount.accountWorkshopId }, select: { paidAddons: true } }))?.paidAddons ?? [])
  // Ek şube hakkı hesap atölyesinde tutulur (#1050); şube sayfası salt okunur gösterir.
  const accountRow = billingAccount.isAccountWorkshop
    ? workshop
    : await prisma.workshop.findUnique({
        where: { id: billingAccount.accountWorkshopId },
        select: {
          id: true,
          name: true,
          extraBranchSlots: true,
          paidBranchSlots: true,
          ocrExtraScans: true,
          ocrExtraScansMonth: true,
          addons: true,
          paidAddons: true,
          addonCancellations: true,
          currentPeriodEnd: true,
        },
      })
  const branchSlotsView = accountRow
    ? {
        extra: accountRow.extraBranchSlots,
        paid: accountRow.paidBranchSlots,
        used: Math.max(0, billingAccount.openWorkshopIds.length - 1),
        isAccount: billingAccount.isAccountWorkshop,
        accountId: billingAccount.accountWorkshopId,
        accountName: billingAccount.isAccountWorkshop ? null : accountRow.name,
      }
    : undefined
  // Ek ruhsat okuma hakkı da hesap atölyesinde (#1113); sayaç hesap geneli.
  const ocrExtraScans = accountRow ? activeOcrExtraScans(accountRow) : 0
  const ocrFairUseLimit = accountRow ? effectiveOcrFairUseLimit(accountRow) : ADDON_OCR_FAIR_USE_LIMIT
  const ocrScansUsed = await countOcrFairUseScans(billingAccount.workshopIds)
  const ocrRenewsAt = ocrFairUseWindow().renewsAt
  // Bekleyen dönem sonu iptalleri hesap satırında yaşar (#1174); şube sayfası salt okunur gösterir.
  const addonCancellationRows = accountRow
    ? buildAdminAddonCancellationRows({
        addonCancellations: accountRow.addonCancellations,
        paidAddons: accountRow.paidAddons,
        addons: accountRow.addons,
        extraBranchSlots: accountRow.extraBranchSlots,
        paidBranchSlots: accountRow.paidBranchSlots,
        currentPeriodEnd: accountRow.currentPeriodEnd,
      })
    : []
  const requesterIds = [
    ...new Set(addonCancellationRows.flatMap((r) => (r.requestedByUserId ? [r.requestedByUserId] : []))),
  ]
  const requesters =
    requesterIds.length > 0
      ? await prisma.user.findMany({
          where: {
            id: { in: requesterIds },
            OR: [
              { workshopId: { in: billingAccount.workshopIds } },
              { memberships: { some: { workshopId: { in: billingAccount.workshopIds } } } },
            ],
          },
          select: { id: true, firstName: true, lastName: true, email: true, username: true },
        })
      : []
  const requesterLabels = Object.fromEntries(
    requesters.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.username || "—"]),
  )
  const paidAddonFeatures = addonFeaturesFor(accountPaidAddons.filter(isAddonOrderKey))
  // Erişim profili ek özelliklerin hepsini zaten açıyorsa admin'e nedenini söyle (#827).
  const allUnlockedReason =
    plan.accessTier === "premium" ? (plan.isTrialing ? ("trial" as const) : ("premium" as const)) : undefined
  // Hesabın şubeleri (#1191): kapalılar ayrışır; kapalı şube için yeniden açma önizlemesi.
  const branchRows = workshop.organizationId
    ? await prisma.workshop.findMany({
        where: { organizationId: workshop.organizationId, kind: "customer" },
        select: { id: true, name: true, city: true, closedAt: true },
      })
    : []
  const reopenPreview =
    workshop.closedAt && canManageTeam ? await getBranchReopenPreview(workshop.id) : null
  const ownerEmail = workshop.users.find((u) => u.role === "owner")?.email ?? workshop.users[0]?.email ?? null
  const acquisitionAdvisorName = workshop.acquisitionAdvisor
    ? salesAdvisorDisplayName(workshop.acquisitionAdvisor.user)
    : null
  const [billingCount, paymentCount, supportCount] = await Promise.all([
    prisma.billingOrder.count({ where: { workshopId: id } }), prisma.paymentTransaction.count({ where: { workshopId: id } }), prisma.supportRequest.count({ where: { workshopId: id } }),
  ])
  const deleteBlockers = [[customerTotal, "müşteri"], [vehicleTotal, "araç"], [serviceOrderTotal, "araç kabulü"], [appointmentTotal, "randevu"], [billingCount, "fatura/sipariş"], [paymentCount, "ödeme"], [supportCount, "destek kaydı"]].filter(([count]) => Number(count) > 0).map(([, label]) => label as string)

  const APPROVAL_BADGE: Record<string, string> = {
    pending: "bg-warning/10 text-warning-strong",
    approved: "bg-success/10 text-success-strong",
    rejected: "bg-destructive/10 text-destructive-strong",
  }
  const SUB_BADGE: Record<string, string> = {
    trialing: "bg-primary/10 text-primary-strong",
    active: "bg-success/10 text-success-strong",
    past_due: "bg-warning/10 text-warning-strong",
    canceled: "bg-muted text-muted-foreground",
  }

  return (
    <div className="space-y-6">
      <Button asChild variant="link" size="inline" className="text-muted-foreground">
        <Link href="/admin/workshops"><ArrowLeft className="size-4" /> İş yerleri</Link>
      </Button>

      {/* Header */}
      <Card size="sm" className="px-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-page-title text-foreground">{workshop.name}</h1>
              <Badge variant="outline" className={cn("text-[11px]", APPROVAL_BADGE[workshop.approvalStatus] ?? "bg-muted")}>
                {APPROVAL_LABELS[workshop.approvalStatus] ?? workshop.approvalStatus}
              </Badge>
              <Badge variant="outline" className={cn("text-[11px]", SUB_BADGE[workshop.subscriptionStatus] ?? "bg-muted")}>
                {SUB_LABELS[workshop.subscriptionStatus] ?? workshop.subscriptionStatus}
              </Badge>
              {workshop.closedAt && <BranchStatusBadge kind="closed" className="text-[11px]" />}
              {isIndefiniteAccess({ ...workshop, lifetimeLite: hasLifetimeLite(workshop) }) && <IndefiniteAccessBadge />}
              <Badge variant="outline" className="text-[11px] bg-muted text-muted-foreground">
                {planLabel(workshop.planTier)}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground mt-1">
              {[workshop.city, workshop.district].filter(Boolean).join(" / ")}
              {ownerEmail && <span> · {ownerEmail}</span>}
            </p>
            {workshop.closedAt && (
              <p className="text-sm text-muted-foreground mt-1">Kapanış: {formatTrDate(workshop.closedAt)}</p>
            )}
            {plan.isTrialing && plan.trialDaysLeft != null && (
              <p className="text-sm text-primary mt-1">Deneme: {plan.trialDaysLeft} iş günü kaldı</p>
            )}
            {plan.subscriptionDaysLeft != null && (
              <p className={cn("text-sm mt-1", plan.subscriptionDaysLeft <= 7 ? "text-warning-strong" : "text-muted-foreground")}>
                Abonelik: {plan.subscriptionDaysLeft} gün kaldı
              </p>
            )}
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
              <Handshake className="size-4 shrink-0" />
              <span>Satış temsilcisi:</span>
              {acquisitionAdvisorName ? (
                salesLead ? (
                  <Link
                    href={salesLeadAdminHref(salesLead.id)}
                    className="font-medium text-primary hover:underline"
                  >
                    {acquisitionAdvisorName}
                  </Link>
                ) : (
                  <span className="font-medium text-foreground">{acquisitionAdvisorName}</span>
                )
              ) : (
                <span className="font-medium text-foreground">Atanmadı</span>
              )}
            </p>
          </div>
          {can(ctx, "impersonate") &&
            (workshop.closedAt ? (
              <p className="shrink-0 text-sm text-muted-foreground">Kapalı şubede oturum açılamaz</p>
            ) : activeUsers === 0 ? (
              <p className="shrink-0 text-sm text-muted-foreground">Aktif kullanıcı yok, taklit edilemez</p>
            ) : (
              <div className="shrink-0">
                <ImpersonateButton workshopId={workshop.id} />
              </div>
            ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {can(ctx, "manageWorkshops") && (
          <WorkshopActions
            w={{
              id: workshop.id,
              approvalStatus: workshop.approvalStatus,
              requestedPlanTier: workshop.requestedPlanTier,
              extraSeats: workshop.extraSeats,
              includedSeats: seatLimit - workshop.extraSeats,
              lifetimeLite: hasLifetimeLite(workshop),
              planTier: workshop.planTier,
              subscriptionStatus: workshop.subscriptionStatus,
              currentPeriodEnd: workshop.currentPeriodEnd?.toISOString() ?? null,
              activeUsers,
              branchSlots: branchSlotsView,
            }}
          />
        )}
        {reopenPreview && (
          <ReopenBranchButton
            workshopId={workshop.id}
            name={workshop.name}
            slots={reopenPreview.slots}
            restorable={reopenPreview.restorable}
            activeOwners={reopenPreview.activeOwners}
          />
        )}
        {can(ctx, "manageWorkshops") && <DeleteWorkshopButton workshopId={workshop.id} name={workshop.name} blockers={deleteBlockers} />}
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Abonelik & Fatura">
          <Field label="Paket" value={planLabel(workshop.planTier)} />
          <Field label="Döngü" value={workshop.billingCycle ? CYCLE_LABELS[workshop.billingCycle] : null} />
          <Field
            label="Dönem bitişi"
            value={
              isIndefiniteAccess({ ...workshop, lifetimeLite: hasLifetimeLite(workshop) })
                ? "Süresiz"
                : workshop.currentPeriodEnd
                  ? formatTrDate(workshop.currentPeriodEnd)
                  : null
            }
          />
          <Field
            label="Talep edilen paket"
            value={workshop.requestedPlanTier ? planLabel(workshop.requestedPlanTier) : null}
          />
          {branchSlotsView && (
            <Field
              label="Şube hakkı"
              value={`${branchSlotsView.used} / ${branchSlotsView.extra} (${branchSlotsView.paid} ücretli · ${Math.max(0, branchSlotsView.extra - branchSlotsView.paid)} tanımlı (ücretsiz))`}
            />
          )}
          <Field label="Fatura ünvanı" value={workshop.invoiceTitle} />
          <Field label="VKN" value={workshop.taxNumber} />
        </Section>

        {branchRows.length > 1 && (
          <Section title="Şubeler" className="w-full md:col-span-2">
            <WorkshopBranches
              rows={branchRows.map((b) => ({
                ...b,
                isAccount: b.id === billingAccount.accountWorkshopId,
                isCurrent: b.id === workshop.id,
              }))}
            />
          </Section>
        )}

        <Section title="Referans Kaynağı">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Referans</p>
              <Badge variant="outline" className="bg-muted text-muted-foreground">
                {ACQUISITION_SOURCE_LABELS[workshop.acquisitionSource]}
              </Badge>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Temsilci</p>
              <Badge
                variant={acquisitionAdvisorName ? "primary-tint" : "secondary"}
              >
                {acquisitionAdvisorName ?? "Atanmadı"}
              </Badge>
            </div>
          </div>
          {(workshop.referralCodeUsed || workshop.referredByWorkshop) && (
            <div className="space-y-3 border-t pt-3">
              {workshop.referralCodeUsed && (
                <Field label="Kullanılan referans kodu" value={<span className="font-mono">{workshop.referralCodeUsed}</span>} />
              )}
              {workshop.referredByWorkshop && (
                <Field
                  label="Davet eden iş yeri"
                  value={
                    <Link href={workshopAdminHref(workshop.referredByWorkshop.id)} className="text-primary hover:underline">
                      {workshop.referredByWorkshop.name}
                    </Link>
                  }
                />
              )}
            </div>
          )}
          {can(ctx, "manageWorkshops") && <AcquisitionEditor workshopId={id} source={workshop.acquisitionSource} advisorId={workshop.acquisitionAdvisorId} advisors={advisors.map((a) => ({ id: a.id, label: [a.user.firstName, a.user.lastName].filter(Boolean).join(" ") || a.user.email || "—" }))} />}
        </Section>

        <Section title="Ekip & Koltuk" className="w-full md:col-span-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-md bg-muted p-3"><p className="text-xs text-muted-foreground">Aktif koltuk</p><p className="mt-1 text-xl font-semibold tabular-nums">{activeUsers} <span className="text-sm font-medium text-muted-foreground">/ {seatLimit}</span></p></div>
            <div className="rounded-md bg-muted p-3"><p className="text-xs text-muted-foreground">Ek koltuk</p><p className="mt-1 text-xl font-semibold tabular-nums">{workshop.extraSeats}</p></div>
          </div>
          <div className="overflow-hidden rounded-md border">
            <Table>
              <TableHeader><TableRow><TableHead>Kullanıcı</TableHead><TableHead>Rol</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">İşlem</TableHead></TableRow></TableHeader>
              <TableBody>{workshop.users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className={cn("max-w-48 truncate font-medium", !u.isActive && "text-muted-foreground line-through")}>{u.email ?? u.username ?? "—"}</TableCell>
                  <TableCell><Badge variant="outline" className="bg-muted text-muted-foreground">{ROLE_LABELS[u.role]}</Badge></TableCell>
                  <TableCell><Badge variant={u.isActive ? "success-tint" : "destructive-tint"}>{u.isActive ? "Aktif" : "Pasif"}</Badge></TableCell>
                  <TableCell className="text-right">{(canManageTeam || (canSendReset && u.isActive && u.email)) && <WorkshopUserActions workshopId={workshop.id} actorUserId={ctx.user.id} user={{ id: u.id, label: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.username || "Kullanıcı", email: u.email, isActive: u.isActive, role: u.role, hasUsername: Boolean(u.username), isPlatformAdmin: u.platformAdmin !== null }} canManage={canManageTeam} canSendReset={canSendReset} />}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        </Section>

        <Section title="Ek Özellikler & Katalog Kotası">
          {can(ctx, "manageWorkshops") ? (
            <WorkshopAddonsForm
              key={`${enabledAddons.join(",")}-${workshop.extraVinQuota}-${paidAddonFeatures.join(",")}`}
              workshopId={workshop.id}
              addons={enabledAddons}
              paidAddonFeatures={paidAddonFeatures}
              extraVinQuota={workshop.extraVinQuota}
              addonBaseQuota={ADDON_VIN_LOOKUP_QUOTA}
              allUnlockedReason={allUnlockedReason}
              paidBranchSlots={branchSlotsView?.paid ?? 0}
              branchCount={workshop.organizationId ? await prisma.workshop.count({ where: { organizationId: workshop.organizationId, kind: "customer" } }) : 1}
            />
          ) : (
            <>
              <Field
                label="Ek özellikler"
                value={enabledAddons.length > 0 ? enabledAddons.map((addon) => FEATURE_CATALOG[addon].name).join(", ") : "Yok"}
              />
              <Field label="Ek katalog kotası" value={`${workshop.extraVinQuota.toLocaleString("tr-TR")} sorgu/ay`} />
            </>
          )}
        </Section>

        {addonCancellationRows.length > 0 && (
          <Section title="Bekleyen Dönem Sonu İptalleri">
            <WorkshopAddonCancellations
              key={addonCancellationRows.map((r) => `${r.key}-${r.requestedQuantity}-${r.state}`).join(",")}
              workshopId={workshop.id}
              rows={addonCancellationRows}
              requesterLabels={requesterLabels}
              isAccount={billingAccount.isAccountWorkshop}
              accountId={billingAccount.accountWorkshopId}
              accountName={billingAccount.isAccountWorkshop ? null : (accountRow?.name ?? null)}
              canManage={can(ctx, "manageWorkshops")}
              currentPeriodEnd={accountRow?.currentPeriodEnd ?? null}
            />
          </Section>
        )}

        <Section title="Ruhsat Okuma (Adil Kullanım)">
          {can(ctx, "manageWorkshops") ? (
            <WorkshopOcrAllowanceForm
              key={`ocr-${ocrExtraScans}`}
              workshopId={workshop.id}
              extraScans={ocrExtraScans}
              baseLimit={ADDON_OCR_FAIR_USE_LIMIT}
              used={ocrScansUsed}
              renewsAt={ocrRenewsAt}
              isAccount={billingAccount.isAccountWorkshop}
              accountId={billingAccount.accountWorkshopId}
              accountName={billingAccount.isAccountWorkshop ? null : (accountRow?.name ?? null)}
            />
          ) : (
            <>
              <Field
                label="Bu ay kullanılan"
                value={`${formatNumber(ocrScansUsed)} / ${formatNumber(ocrFairUseLimit)} tarama`}
              />
              <Field label="Ek ruhsat okuma hakkı (bu ay)" value={formatNumber(ocrExtraScans)} />
              <Field label="Sıfırlanma" value={formatTrLongDate(ocrRenewsAt)} />
            </>
          )}
        </Section>

        {can(ctx, "manageWorkshops") && (
          <Section title="GetirBakım İskontosu">
            <BakimxDiscountForm workshopId={workshop.id} currentDiscountBps={workshop.bakimxDiscountBps} />
          </Section>
        )}

        <Section title="Kullanım">
          <UsageDateFilter key={`usage-${usageRange.from}-${usageRange.to}`} from={usageRange.from} to={usageRange.to} />
          <Field label="Müşteri" value={String(customerCount)} />
          <Field label="Araç" value={String(vehicleCount)} />
          <Field label="Araç kabulü" value={String(orderCount)} />
          <Field label="Randevu" value={String(appointmentCount)} />
        </Section>

        <Section title="Sipariş Geçmişi" className="w-full md:col-span-2">
          <WorkshopOrderFilters
            key={`orders-${orderFilters.from}-${orderFilters.to}-${orderFilters.status}-${orderFilters.plan}-${orderFilters.cycle}`}
            from={orderFilters.from}
            to={orderFilters.to}
            status={orderFilters.status}
            plan={orderFilters.plan}
            cycle={orderFilters.cycle}
            hasFilters={orderFiltersActive}
          />
          {orders.length === 0 ? (
            <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
              {orderFiltersActive ? "Filtrelere uyan sipariş bulunamadı." : "Sipariş yok."}
            </p>
          ) : (
            <div className="overflow-hidden rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tarih</TableHead>
                    <TableHead>Paket</TableHead>
                    <TableHead>Faturalama</TableHead>
                    <TableHead className="text-right">Tutar</TableHead>
                    <TableHead>Durum</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell>{formatTrDate(order.createdAt)}</TableCell>
                      <TableCell className="font-medium">{describeBillingOrder(order).title}</TableCell>
                      <TableCell>{CYCLE_LABELS[order.billingCycle] ?? order.billingCycle}</TableCell>
                      <TableCell className="text-right font-medium">{formatMinor(order.amountMinor)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            order.status === "confirmed"
                              ? "success-tint"
                              : order.status === "cancelled"
                                ? "secondary"
                                : "warning-tint"
                          }
                          className="text-[11px]"
                        >
                          {ORDER_STATUS_LABELS[order.status] ?? order.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">Toplam {billingOrderFilteredCount} kayıt</p>
            {orderPageCount > 1 && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" asChild={orderPage > 1} disabled={orderPage <= 1}>
                  {orderPage > 1 ? (
                    <Link href={pageHref(id, query, orderPage - 1)}>
                      <ChevronLeft /> Önceki
                    </Link>
                  ) : (
                    <span><ChevronLeft /> Önceki</span>
                  )}
                </Button>
                <span className="text-xs text-muted-foreground">{orderPage} / {orderPageCount}</span>
                <Button variant="outline" size="sm" asChild={orderPage < orderPageCount} disabled={orderPage >= orderPageCount}>
                  {orderPage < orderPageCount ? (
                    <Link href={pageHref(id, query, orderPage + 1)}>
                      Sonraki <ChevronRight />
                    </Link>
                  ) : (
                    <span>Sonraki <ChevronRight /></span>
                  )}
                </Button>
              </div>
            )}
          </div>
        </Section>
      </div>

      <WorkshopActivityTables workshopId={id} />
    </div>
  )
}
