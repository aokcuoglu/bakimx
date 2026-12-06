import "server-only"
import type { Prisma, UserRole } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { lockAccountThenBranchesTx } from "@/lib/billing/account-lock"
import { evaluateBranchSlots, pendingBranchSlotCancellation } from "@/lib/billing/branch-slots"
import { IN_SERVICE_ORDER_STATUSES } from "@/lib/orders/status-filter"
import { OPEN_BAKIMX_ORDER_STATUSES } from "@/lib/catalog/bakimx-order"
import { OPEN_PROCUREMENT_PARTNER_STATUSES } from "@/lib/external-procurement/types"
import {
  BRANCH_CLOSE_ERRORS,
  evaluateBranchCloseEligibility,
  openAppointmentWhere,
  planBranchCloseStaleLinks,
  planBranchCloseUsers,
  type BranchCloseReason,
} from "@/lib/branches/close-branch"

type BranchCloseCounts = {
  inService: number
  openAppointments: number
  unpaidOrders: number
  stockItems: number
  lockedOutUsers: number
  /** Açık GetirBakım siparişleri — kapatmayı engellemez, yalnız uyarır (#1200). */
  openProcurementOrders: number
  /** Açık BakımX depo siparişleri — kapatmayı engellemez, yalnız uyarır (#1200). */
  openDepotOrders: number
}

const ZERO_COUNTS: BranchCloseCounts = {
  inService: 0,
  openAppointments: 0,
  unpaidOrders: 0,
  stockItems: 0,
  lockedOutUsers: 0,
  openProcurementOrders: 0,
  openDepotOrders: 0,
}

type BranchCloseActor = { accountWorkshopId: string; actorUserId: string }

/**
 * Şube kapanınca giriş yapamayacak kullanıcı sayısı — kapatmanın kendisiyle aynı
 * plan (`planBranchCloseUsers`) üzerinden: başka açık şubesi olan e-postalı
 * kullanıcılar taşınacağı için sayılmaz, işlemi yapan sahip de sayılmaz.
 */
async function countLockedOutUsers(
  db: Prisma.TransactionClient,
  branchIds: string[],
  actor: BranchCloseActor,
): Promise<Map<string, number>> {
  const homeUsers = await db.user.findMany({
    where: { workshopId: { in: branchIds }, isActive: true, id: { not: actor.actorUserId } },
    select: { id: true, username: true, isActive: true, workshopId: true },
  })
  const otherMemberships = homeUsers.length
    ? await db.workshopMembership.findMany({
        where: {
          userId: { in: homeUsers.map((u) => u.id) },
          isActive: true,
          workshop: { kind: "customer", closedAt: null },
        },
        select: { userId: true, workshopId: true, role: true, createdAt: true },
      })
    : []
  const result = new Map<string, number>()
  for (const branchId of branchIds) {
    const plan = planBranchCloseUsers({
      branchId,
      accountWorkshopId: actor.accountWorkshopId,
      users: homeUsers.filter((u) => u.workshopId === branchId),
      otherMemberships,
    })
    result.set(branchId, plan.deactivate.length)
  }
  return result
}

/**
 * Engeller (serviste iş emri, açık randevu) ve uyarılar, şube başına tek sorgu turunda.
 * Açık GetirBakım / BakımX depo siparişleri yalnız uyarıdır (#1200): kapanış onları
 * iptal etmez, gelen güncellemeler kapalı şubede de işlenmeye devam eder (#1192).
 */
async function countBranchCloseState(
  db: Prisma.TransactionClient,
  branchIds: string[],
  now: Date,
  actor: BranchCloseActor,
): Promise<Map<string, BranchCloseCounts>> {
  const result = new Map<string, BranchCloseCounts>()
  if (branchIds.length === 0) return result
  const inBranches = { workshopId: { in: branchIds } }
  const [inService, appointments, unpaid, stock, lockedOut, procurement, depot] = await Promise.all([
    db.serviceOrder.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, status: { in: IN_SERVICE_ORDER_STATUSES } },
      _count: { _all: true },
    }),
    db.appointment.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, ...openAppointmentWhere(now) },
      _count: { _all: true },
    }),
    db.serviceOrder.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, status: "delivered", paymentStatus: { in: ["unpaid", "partial"] } },
      _count: { _all: true },
    }),
    db.partStockItem.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, isActive: true, stockQty: { gt: 0 } },
      _count: { _all: true },
    }),
    countLockedOutUsers(db, branchIds, actor),
    db.externalProcurementOrder.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, partnerStatus: { in: [...OPEN_PROCUREMENT_PARTNER_STATUSES] } },
      _count: { _all: true },
    }),
    db.bakimxOrder.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, status: { in: OPEN_BAKIMX_ORDER_STATUSES } },
      _count: { _all: true },
    }),
  ])
  const add = (rows: { workshopId: string; _count: { _all: number } }[], key: keyof BranchCloseCounts) => {
    for (const row of rows) {
      const counts = result.get(row.workshopId) ?? { ...ZERO_COUNTS }
      counts[key] = row._count._all
      result.set(row.workshopId, counts)
    }
  }
  add(inService, "inService")
  add(appointments, "openAppointments")
  add(unpaid, "unpaidOrders")
  add(stock, "stockItems")
  add(procurement, "openProcurementOrders")
  add(depot, "openDepotOrders")
  for (const [branchId, n] of lockedOut) {
    if (n === 0) continue
    const counts = result.get(branchId) ?? { ...ZERO_COUNTS }
    counts.lockedOutUsers = n
    result.set(branchId, counts)
  }
  return result
}

export type BranchCloseRow = {
  id: string
  name: string
  city: string
  blockers: { inService: number; openAppointments: number }
  warnings: {
    unpaidOrders: number
    stockItems: number
    lockedOutUsers: number
    openProcurementOrders: number
    openDepotOrders: number
  }
}

/**
 * Ana şubenin "Şubeler" bölümü: hesabın açık şubeleri (ana şube hariç), her
 * birinin kapatma engelleri ve uyarılarıyla. Ana şube dışından çağrılırsa ya da
 * hesap hiç şube açmamışsa `null` (bölüm hiç çizilmez); son şube kapatılınca boş
 * liste döner ki bölüm — ve başarı sonrası odaklanan başlığı — yerinde kalsın.
 */
export async function getBranchCloseOverview(
  workshop: { id: string; organizationId: string | null },
  actorUserId: string,
  now: Date = new Date(),
): Promise<BranchCloseRow[] | null> {
  const account = await resolveBillingAccount(workshop)
  if (!account.isAccountWorkshop || !account.organizationId) return null
  if (account.workshopIds.length <= 1) return null
  const branches = await prisma.workshop.findMany({
    where: {
      organizationId: account.organizationId,
      kind: "customer",
      closedAt: null,
      id: { not: account.accountWorkshopId },
    },
    select: { id: true, name: true, city: true },
    orderBy: { name: "asc" },
  })
  if (branches.length === 0) return []
  const counts = await countBranchCloseState(
    prisma,
    branches.map((b) => b.id),
    now,
    { accountWorkshopId: account.accountWorkshopId, actorUserId },
  )
  return branches.map((branch) => {
    const c = counts.get(branch.id) ?? ZERO_COUNTS
    return {
      id: branch.id,
      name: branch.name,
      city: branch.city,
      blockers: { inService: c.inService, openAppointments: c.openAppointments },
      warnings: {
        unpaidOrders: c.unpaidOrders,
        stockItems: c.stockItems,
        lockedOutUsers: c.lockedOutUsers,
        openProcurementOrders: c.openProcurementOrders,
        openDepotOrders: c.openDepotOrders,
      },
    }
  })
}

export type CloseBranchTxInput = {
  actorUserId: string
  actorRole: UserRole
  impersonating: boolean
  session: { workshopId: string; organizationId: string | null }
  branchId: string
  now: Date
}

export type CloseBranchTxResult =
  | { ok: true; branchName: string; usedAfter: number; limit: number }
  | { ok: false; reason: BranchCloseReason; error: string }

/**
 * Şubeyi yumuşak kapatır (#1176). Hiçbir kayıt silinmez: şube `closedAt` alır,
 * üyelikleri pasiflenir, bekleyen davetleri iptal edilir; ev atölyesi bu şube olan
 * kullanıcılar başka şubeye taşınır ya da pasiflenir. Kilit sırası #1127: önce
 * hesap, sonra şube — engeller ve hak sayımı kilitten SONRA okunur.
 */
export async function closeBranchTx(
  tx: Prisma.TransactionClient,
  input: CloseBranchTxInput,
): Promise<CloseBranchTxResult> {
  const { branchId, now } = input
  const sessionWorkshop = { id: input.session.workshopId, organizationId: input.session.organizationId }
  const account = await resolveBillingAccount(sessionWorkshop, tx)
  // Başka kuruluşun satırını kilitlemeyiz; uygunluk kontrolü onu zaten reddeder.
  const sameOrg = account.organizationId
    ? await tx.workshop.findFirst({
        where: { id: branchId, organizationId: account.organizationId, kind: "customer" },
        select: { id: true },
      })
    : null
  await lockAccountThenBranchesTx(tx, account.accountWorkshopId, sameOrg ? [branchId] : [])

  const target = await tx.workshop.findUnique({
    where: { id: branchId },
    select: { id: true, organizationId: true, kind: true, closedAt: true, name: true },
  })
  const counts =
    (
      await countBranchCloseState(tx, [branchId], now, {
        accountWorkshopId: account.accountWorkshopId,
        actorUserId: input.actorUserId,
      })
    ).get(branchId) ?? ZERO_COUNTS
  const eligibility = evaluateBranchCloseEligibility({
    isAccountSession: account.accountWorkshopId === input.session.workshopId,
    actorRole: input.actorRole,
    impersonating: input.impersonating,
    organizationId: account.organizationId,
    accountWorkshopId: account.accountWorkshopId,
    branchId,
    target,
    inServiceOrders: counts.inService,
    openAppointments: counts.openAppointments,
  })
  if (!eligibility.ok) return eligibility
  // Uygunluk hedefi zaten doğruladı; daraltma yalnız tip için.
  if (!target) return { ok: false, reason: "not_found", error: BRANCH_CLOSE_ERRORS.not_found }

  const fresh = await resolveBillingAccount(sessionWorkshop, tx)
  const accountRow = await tx.workshop.findUnique({
    where: { id: account.accountWorkshopId },
    select: {
      extraBranchSlots: true,
      paidBranchSlots: true,
      addons: true,
      addonCancellations: true,
      subscriptionStatus: true,
    },
  })
  const usedBefore = Math.max(0, fresh.openWorkshopIds.length - 1)

  await tx.workshop.update({ where: { id: branchId }, data: { closedAt: now } })

  const memberships = await tx.workshopMembership.findMany({
    where: { workshopId: branchId, isActive: true },
    select: { id: true },
  })
  await tx.workshopMembership.updateMany({
    where: { workshopId: branchId, isActive: true },
    data: { isActive: false },
  })

  const invites = await tx.invite.findMany({
    where: { workshopId: branchId, status: "pending" },
    select: { id: true },
  })
  await tx.invite.updateMany({
    where: { workshopId: branchId, status: "pending" },
    data: { status: "revoked" },
  })

  const homeUsers = await tx.user.findMany({
    where: { workshopId: branchId },
    select: {
      id: true,
      username: true,
      isActive: true,
      teamId: true,
      technicianId: true,
      team: { select: { workshopId: true } },
      technician: { select: { workshopId: true } },
    },
  })
  const otherMemberships = homeUsers.length
    ? await tx.workshopMembership.findMany({
        where: {
          userId: { in: homeUsers.map((u) => u.id) },
          isActive: true,
          workshopId: { not: branchId },
          workshop: { kind: "customer", closedAt: null },
        },
        select: { userId: true, workshopId: true, role: true, createdAt: true },
      })
    : []
  const userPlan = planBranchCloseUsers({
    branchId,
    accountWorkshopId: account.accountWorkshopId,
    users: homeUsers,
    otherMemberships,
  })
  for (const move of userPlan.repoint) {
    // Kapanan şubenin ekip ve personel bağı taşınanda temizlenir (#1504).
    await tx.user.update({
      where: { id: move.userId },
      data: {
        workshopId: move.workshopId,
        role: move.role,
        ...(move.clearedTeamId ? { teamId: null } : {}),
        ...(move.clearedTechnicianId ? { technicianId: null } : {}),
      },
    })
  }
  if (userPlan.deactivate.length > 0) {
    await tx.user.updateMany({ where: { id: { in: userPlan.deactivate } }, data: { isActive: false } })
  }

  // Başka atölyeye geçmiş ama kapanan şubenin ekip/personel bağını taşıyan kullanıcılar (#1504).
  const linkedElsewhere = await tx.user.findMany({
    where: {
      workshopId: { not: branchId },
      OR: [{ team: { workshopId: branchId } }, { technician: { workshopId: branchId } }],
    },
    select: {
      id: true,
      teamId: true,
      technicianId: true,
      team: { select: { workshopId: true } },
      technician: { select: { workshopId: true } },
    },
  })
  const clearedLinks = planBranchCloseStaleLinks({ branchId, users: linkedElsewhere })
  for (const link of clearedLinks) {
    await tx.user.update({
      where: { id: link.userId },
      data: {
        ...(link.clearedTeamId ? { teamId: null } : {}),
        ...(link.clearedTechnicianId ? { technicianId: null } : {}),
      },
    })
  }

  const slots = evaluateBranchSlots({
    customerWorkshopCount: fresh.openWorkshopIds.length - 1,
    extraBranchSlots: accountRow?.extraBranchSlots ?? 0,
    isTrialing: accountRow?.subscriptionStatus === "trialing",
    pendingCancelledSlots: accountRow ? pendingBranchSlotCancellation(accountRow) : 0,
  })

  // Doğrudan yazılır (AuditLogAction değil): teknisyen bildirimi tetiklemez, aynı işlemde kalır.
  await tx.auditLog.create({
    data: {
      workshopId: account.accountWorkshopId,
      actorUserId: input.actorUserId,
      entityType: "Workshop",
      entityId: branchId,
      action: "branch_closed",
      metadataJson: JSON.stringify({
        branchId,
        branchName: target.name,
        usedBefore,
        usedAfter: slots.used,
        deactivatedMembershipIds: memberships.map((m) => m.id),
        deactivatedUserIds: userPlan.deactivate,
        repointedUsers: userPlan.repoint,
        clearedLinks,
        revokedInviteIds: invites.map((i) => i.id),
        warnings: {
          unpaidOrders: counts.unpaidOrders,
          stockItems: counts.stockItems,
          lockedOutUsers: counts.lockedOutUsers,
          openProcurementOrders: counts.openProcurementOrders,
          openDepotOrders: counts.openDepotOrders,
        },
      }),
    },
  })

  return { ok: true, branchName: target.name, usedAfter: slots.used, limit: slots.limit }
}
