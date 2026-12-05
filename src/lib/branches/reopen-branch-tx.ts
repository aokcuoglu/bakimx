// Yalnız göreli içe aktarım: scripts/ de (CLI `reopen-branch`) aynı kuralı çalıştırabilsin
// diye yalnız göreli içe aktarım kullanır (takma ad ve sunucu-işareti yok). Veritabanı bağlantısı çağırandan gelir (`tx`).
import type { Prisma } from "@prisma/client"
import { resolveBillingAccountWith } from "../billing/account-resolve"
import { lockAccountThenBranchesTx } from "../billing/account-lock"
import { evaluateBranchSlots, pendingBranchSlotCancellation } from "../billing/branch-slots"
import {
  BRANCH_REOPEN_ERRORS,
  evaluateBranchReopenEligibility,
  parseBranchClosedAudit,
  type BranchReopenReason,
} from "./reopen-branch"

type Db = Prisma.TransactionClient

export type SlotState = { used: number; limit: number; pendingCancel: number; canCreate: boolean }

/** Hesabın şube hakkı: kullanım yalnız açık şubelerden, kural `POST /api/branches` ile aynı. */
export async function readSlots(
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

export async function lastClosedAudit(db: Db, accountWorkshopId: string, branchId: string) {
  return db.auditLog.findFirst({
    where: { workshopId: accountWorkshopId, entityType: "Workshop", entityId: branchId, action: "branch_closed" },
    orderBy: { createdAt: "desc" },
    select: { id: true, metadataJson: true },
  })
}

/** Hesap atölyesinin aktif sahipleri: işlem ve önizleme aynı süzgeci kullanır. */
export function activeAccountOwnerWhere(accountWorkshopId: string) {
  return { workshopId: accountWorkshopId, role: "owner" as const, isActive: true, user: { isActive: true } }
}

export type ReopenBranchTxInput = {
  /** Yönetici arayüzünde oturum sahibi; CLI'da `null`. */
  actorUserId: string | null
  /** Denetim kaydına yazılır: işlem hangi yüzeyden geldi. */
  source: "admin" | "cli"
  branchId: string
  restoreAccess: boolean
  now: Date
}

export type ReopenBranchTxResult =
  | {
      ok: true
      branchName: string
      usedAfter: number
      limit: number
      accountWorkshopId: string
      ownerCount: number
      reactivated: { memberships: number; users: number }
    }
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

  const first = await resolveBillingAccountWith(tx, { id: branchId, organizationId })
  await lockAccountThenBranchesTx(tx, first.accountWorkshopId, [branchId])

  const target = await tx.workshop.findUnique({
    where: { id: branchId },
    select: { id: true, organizationId: true, kind: true, closedAt: true, name: true },
  })
  const account = await resolveBillingAccountWith(tx, { id: branchId, organizationId })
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
    where: activeAccountOwnerWhere(account.accountWorkshopId),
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
        source: input.source,
        sourceAuditId,
        reactivatedMembershipIds: membershipIds,
        reactivatedUserIds: userIds,
        ownerMembershipUserIds: owners.map((o) => o.userId),
        notRestored: { revokedInvites: true },
      }),
    },
  })

  return {
    ok: true,
    branchName: target.name,
    usedAfter: slots.used + 1,
    limit: slots.limit,
    accountWorkshopId: account.accountWorkshopId,
    ownerCount: owners.length,
    reactivated: { memberships: membershipIds.length, users: userIds.length },
  }
}
