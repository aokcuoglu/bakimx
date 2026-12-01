import "server-only"
import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { lockAccountThenBranchesTx } from "@/lib/billing/account-lock"
import { evaluateBranchSlots, pendingBranchSlotCancellation } from "@/lib/billing/branch-slots"
import {
  BRANCH_REOPEN_ERRORS,
  evaluateBranchReopenEligibility,
  parseBranchClosedAudit,
  type BranchReopenReason,
} from "@/lib/branches/reopen-branch"

type Db = Prisma.TransactionClient

type SlotState = { used: number; limit: number; pendingCancel: number; canCreate: boolean }

/** Hesabın şube hakkı: kullanım yalnız açık şubelerden, kural `POST /api/branches` ile aynı. */
async function readSlots(
  db: Db,
  account: { accountWorkshopId: string; openWorkshopIds: string[] },
): Promise<SlotState> {
  const row = await db.workshop.findUnique({
    where: { id: account.accountWorkshopId },
    select: {
      extraBranchSlots: true,
      paidBranchSlots: true,
      addons: true,
      addonCancellations: true,
      subscriptionStatus: true,
    },
  })
  const pendingCancel = row ? pendingBranchSlotCancellation(row) : 0
  const slots = evaluateBranchSlots({
    customerWorkshopCount: account.openWorkshopIds.length,
    extraBranchSlots: row?.extraBranchSlots ?? 0,
    isTrialing: row?.subscriptionStatus === "trialing",
    pendingCancelledSlots: pendingCancel,
  })
  return { used: slots.used, limit: slots.limit, pendingCancel, canCreate: slots.canCreate }
}

async function lastClosedAudit(db: Db, accountWorkshopId: string, branchId: string) {
  return db.auditLog.findFirst({
    where: { workshopId: accountWorkshopId, entityType: "Workshop", entityId: branchId, action: "branch_closed" },
    orderBy: { createdAt: "desc" },
    select: { id: true, metadataJson: true },
  })
}

export type ReopenBranchTxInput = {
  actorUserId: string
  branchId: string
  restoreAccess: boolean
  now: Date
}

export type ReopenBranchTxResult =
  | { ok: true; branchName: string; usedAfter: number; limit: number }
  | { ok: false; reason: BranchReopenReason; error: string }

/**
 * Kapalı şubeyi yeniden açar (#1191). Kilit sırası #1127: önce hesap, sonra şube;
 * hak sayımı kilitten SONRA okunur. Şube hakkı yoksa hiçbir şey yazılmaz. Plan ve
 * ek özellik alanları kopyalanmaz: yayılım zaten kapalı satırları da kapsar (#1128).
 */
export async function reopenBranchTx(tx: Db, input: ReopenBranchTxInput): Promise<ReopenBranchTxResult> {
  const { branchId, now } = input
  const found = await tx.workshop.findFirst({
    where: { id: branchId, kind: "customer" },
    select: { id: true, organizationId: true },
  })
  if (!found || !found.organizationId) {
    return { ok: false, reason: "not_found", error: BRANCH_REOPEN_ERRORS.not_found }
  }
  const organizationId = found.organizationId

  const first = await resolveBillingAccount({ id: branchId, organizationId }, tx)
  await lockAccountThenBranchesTx(tx, first.accountWorkshopId, [branchId])

  const target = await tx.workshop.findUnique({
    where: { id: branchId },
    select: { id: true, organizationId: true, kind: true, closedAt: true, name: true },
  })
  const account = await resolveBillingAccount({ id: branchId, organizationId }, tx)
  const slots = await readSlots(tx, account)
  const eligibility = evaluateBranchReopenEligibility({
    branchId,
    accountWorkshopId: account.accountWorkshopId,
    organizationId,
    target,
    slots,
  })
  if (!eligibility.ok) return eligibility
  const closedAtBefore = target?.closedAt
  if (!target || !closedAtBefore) return { ok: false, reason: "not_closed", error: BRANCH_REOPEN_ERRORS.not_closed }

  await tx.workshop.update({ where: { id: branchId }, data: { closedAt: null } })

  // Sahip erişimi her durumda geri verilir: yönetici kendi şubesine girebilmeli.
  const owners = await tx.workshopMembership.findMany({
    where: { workshopId: account.accountWorkshopId, role: "owner", isActive: true, user: { isActive: true } },
    select: { userId: true },
  })
  for (const owner of owners) {
    await tx.workshopMembership.upsert({
      where: { userId_workshopId: { userId: owner.userId, workshopId: branchId } },
      create: { userId: owner.userId, workshopId: branchId, role: "owner", isActive: true },
      update: { isActive: true, role: "owner" },
    })
  }

  let sourceAuditId: string | null = null
  let membershipIds: string[] = []
  let userIds: string[] = []
  if (input.restoreAccess) {
    const closed = await lastClosedAudit(tx, account.accountWorkshopId, branchId)
    if (closed) {
      sourceAuditId = closed.id
      const parsed = parseBranchClosedAudit(closed.metadataJson)
      // Kimlikler denetim kaydından gelir ama yalnız bu şubenin pasif satırlarına dokunulur.
      if (parsed.deactivatedMembershipIds.length > 0) {
        const rows = await tx.workshopMembership.findMany({
          where: { id: { in: parsed.deactivatedMembershipIds }, workshopId: branchId, isActive: false },
          select: { id: true },
        })
        membershipIds = rows.map((r) => r.id)
        if (membershipIds.length > 0) {
          await tx.workshopMembership.updateMany({
            where: { id: { in: membershipIds }, workshopId: branchId, isActive: false },
            data: { isActive: true },
          })
        }
      }
      if (parsed.deactivatedUserIds.length > 0) {
        const rows = await tx.user.findMany({
          where: { id: { in: parsed.deactivatedUserIds }, workshopId: branchId, isActive: false },
          select: { id: true },
        })
        userIds = rows.map((r) => r.id)
        if (userIds.length > 0) {
          await tx.user.updateMany({
            where: { id: { in: userIds }, workshopId: branchId, isActive: false },
            data: { isActive: true },
          })
        }
      }
    }
  }

  // Doğrudan yazılır (AuditLogAction değil): teknisyen bildirimi tetiklemez, aynı işlemde kalır.
  await tx.auditLog.create({
    data: {
      workshopId: account.accountWorkshopId,
      actorUserId: input.actorUserId,
      entityType: "Workshop",
      entityId: branchId,
      action: "branch_reopened",
      metadataJson: JSON.stringify({
        branchId,
        branchName: target.name,
        closedAt: closedAtBefore.toISOString(),
        reopenedAt: now.toISOString(),
        usedBefore: slots.used,
        usedAfter: slots.used + 1,
        limit: slots.limit,
        restoreAccess: input.restoreAccess,
        sourceAuditId,
        reactivatedMembershipIds: membershipIds,
        reactivatedUserIds: userIds,
        ownerMembershipUserIds: owners.map((o) => o.userId),
        notRestored: { revokedInvites: true },
      }),
    },
  })

  return { ok: true, branchName: target.name, usedAfter: slots.used + 1, limit: slots.limit }
}

export type BranchReopenPreview = {
  slots: SlotState
  /** Kapatmada pasiflenen ve hâlâ pasif olan, geri açılabilecek kayıtlar. */
  restorable: { memberships: number; users: number }
}

/** Salt okunur önizleme (iletişim kutusu): hak durumu ve geri açılabilecek kayıt sayıları. */
export async function getBranchReopenPreview(branchId: string): Promise<BranchReopenPreview | null> {
  const found = await prisma.workshop.findFirst({
    where: { id: branchId, kind: "customer", closedAt: { not: null } },
    select: { id: true, organizationId: true },
  })
  if (!found?.organizationId) return null
  const account = await resolveBillingAccount({ id: branchId, organizationId: found.organizationId }, prisma)
  const slots = await readSlots(prisma, account)
  const closed = await lastClosedAudit(prisma, account.accountWorkshopId, branchId)
  const parsed = parseBranchClosedAudit(closed?.metadataJson)
  const [memberships, users] = await Promise.all([
    parsed.deactivatedMembershipIds.length
      ? prisma.workshopMembership.count({
          where: { id: { in: parsed.deactivatedMembershipIds }, workshopId: branchId, isActive: false },
        })
      : 0,
    parsed.deactivatedUserIds.length
      ? prisma.user.count({ where: { id: { in: parsed.deactivatedUserIds }, workshopId: branchId, isActive: false } })
      : 0,
  ])
  return { slots, restorable: { memberships, users } }
}
