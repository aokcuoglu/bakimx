import "server-only"
import type { Prisma, UserRole } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { lockAccountThenBranchesTx } from "@/lib/billing/account-lock"
import { evaluateBranchSlots, pendingBranchSlotCancellation } from "@/lib/billing/branch-slots"
import { IN_SERVICE_ORDER_STATUSES } from "@/lib/orders/status-filter"
import {
  BRANCH_CLOSE_ERRORS,
  evaluateBranchCloseEligibility,
  openAppointmentWhere,
  planBranchCloseUsers,
  type BranchCloseReason,
} from "@/lib/branches/close-branch"

type BranchCloseCounts = {
  inService: number
  openAppointments: number
  unpaidOrders: number
  stockItems: number
  members: number
}

const ZERO_COUNTS: BranchCloseCounts = { inService: 0, openAppointments: 0, unpaidOrders: 0, stockItems: 0, members: 0 }

/** Engeller (serviste iş emri, açık randevu) ve uyarılar, şube başına tek sorgu turunda. */
async function countBranchCloseState(
  db: Prisma.TransactionClient,
  branchIds: string[],
  now: Date,
): Promise<Map<string, BranchCloseCounts>> {
  const result = new Map<string, BranchCloseCounts>()
  if (branchIds.length === 0) return result
  const inBranches = { workshopId: { in: branchIds } }
  const [inService, appointments, unpaid, stock, members] = await Promise.all([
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
    db.workshopMembership.groupBy({
      by: ["workshopId"],
      where: { ...inBranches, isActive: true },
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
  add(members, "members")
  return result
}

export type BranchCloseRow = {
  id: string
  name: string
  city: string
  blockers: { inService: number; openAppointments: number }
  warnings: { unpaidOrders: number; stockItems: number; members: number }
}

/**
 * Ana şubenin "Şubeler" bölümü: hesabın açık şubeleri (ana şube hariç), her
 * birinin kapatma engelleri ve uyarılarıyla. Ana şube dışından çağrılırsa boş döner.
 */
export async function getBranchCloseOverview(
  workshop: { id: string; organizationId: string | null },
  now: Date = new Date(),
): Promise<BranchCloseRow[]> {
  const account = await resolveBillingAccount(workshop)
  if (!account.isAccountWorkshop || !account.organizationId) return []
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
  const counts = await countBranchCloseState(prisma, branches.map((b) => b.id), now)
  return branches.map((branch) => {
    const c = counts.get(branch.id) ?? ZERO_COUNTS
    return {
      id: branch.id,
      name: branch.name,
      city: branch.city,
      blockers: { inService: c.inService, openAppointments: c.openAppointments },
      warnings: { unpaidOrders: c.unpaidOrders, stockItems: c.stockItems, members: c.members },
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
  const counts = (await countBranchCloseState(tx, [branchId], now)).get(branchId) ?? ZERO_COUNTS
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
    select: { id: true, username: true, isActive: true },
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
    await tx.user.update({ where: { id: move.userId }, data: { workshopId: move.workshopId, role: move.role } })
  }
  if (userPlan.deactivate.length > 0) {
    await tx.user.updateMany({ where: { id: { in: userPlan.deactivate } }, data: { isActive: false } })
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
        revokedInviteIds: invites.map((i) => i.id),
        warnings: { unpaidOrders: counts.unpaidOrders, stockItems: counts.stockItems, members: counts.members },
      }),
    },
  })

  return { ok: true, branchName: target.name, usedAfter: slots.used, limit: slots.limit }
}
