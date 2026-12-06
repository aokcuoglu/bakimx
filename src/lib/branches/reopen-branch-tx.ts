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
  planBranchReopenRestores,
  type BranchClosedAudit,
  type BranchReopenReason,
  type BranchReopenRestoreInput,
  type BranchReopenRestorePlan,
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

/**
 * Geri yükleme planının girdisi (#1511). Hepsi kapsamlı okumadır: kullanıcılar denetim
 * kimlikleriyle, üyelik/ekip/personel yalnız `branchId` ile. `extraActiveMembershipIds`
 * salt-okunur önizleme içindir (üyelik henüz geri açılmadı; açılmış sayılır).
 */
export async function readReopenRestoreState(
  db: Db,
  args: { branchId: string; accountWorkshopIds: string[]; audit: BranchClosedAudit; extraActiveMembershipIds?: string[] },
): Promise<BranchReopenRestoreInput> {
  const { branchId, audit } = args
  const userIds = [
    ...new Set([...audit.repointedUsers.map((u) => u.userId), ...audit.clearedLinks.map((u) => u.userId)]),
  ]
  const teamIds = [
    ...new Set(
      [...audit.repointedUsers, ...audit.clearedLinks].flatMap((u) => (u.clearedTeamId ? [u.clearedTeamId] : [])),
    ),
  ]
  const technicianIds = [
    ...new Set(
      [...audit.repointedUsers, ...audit.clearedLinks].flatMap((u) =>
        u.clearedTechnicianId ? [u.clearedTechnicianId] : [],
      ),
    ),
  ]
  const extra = args.extraActiveMembershipIds ?? []
  const [users, memberships, teams, technicians] = await Promise.all([
    userIds.length
      ? db.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, workshopId: true, isActive: true, username: true, teamId: true, technicianId: true },
        })
      : [],
    audit.repointedUsers.length
      ? db.workshopMembership.findMany({
          where: {
            workshopId: branchId,
            userId: { in: audit.repointedUsers.map((u) => u.userId) },
            OR: [{ isActive: true }, { id: { in: extra } }],
          },
          select: { userId: true, role: true },
        })
      : [],
    teamIds.length
      ? db.workshopTeam.findMany({ where: { id: { in: teamIds }, workshopId: branchId }, select: { id: true } })
      : [],
    technicianIds.length
      ? db.technician.findMany({
          where: { id: { in: technicianIds }, workshopId: branchId },
          select: { id: true, linkedUsers: { select: { id: true }, take: 1 } },
        })
      : [],
  ])
  return {
    branchId,
    accountWorkshopIds: args.accountWorkshopIds,
    audit,
    users,
    activeBranchMemberships: memberships,
    branchTeamIds: teams.map((t) => t.id),
    branchTechnicianIds: technicians.map((t) => t.id),
    linkableTechnicianIds: technicians.filter((t) => t.linkedUsers.length === 0).map((t) => t.id),
  }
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
      reactivated: { memberships: number; users: number; homes: number; links: number }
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
  let restore: BranchReopenRestorePlan = { homes: [], links: [], skipped: [] }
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
      restore = await applyReopenRestores(tx, {
        branchId,
        accountWorkshopIds: account.workshopIds,
        audit: parsed,
      })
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
        restoredHomeUsers: restore.homes,
        restoredLinks: restore.links,
        skippedRestores: restore.skipped,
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
    reactivated: {
      memberships: membershipIds.length,
      users: userIds.length,
      homes: restore.homes.length,
      links: restore.links.length,
    },
  }
}

/**
 * Planı koşullu `updateMany` ile uygular: araya giren bir değişiklik (başka atölyede üye
 * düzenleme) üzerine yazmak yerine `raced` atlaması olur. Diğer atölyeler KİLİTLENMEZ:
 * hesap+şube kilidi zaten tutuluyor, sonradan sıra dışı kilit #1127 sırasını bozardı.
 */
async function applyReopenRestores(
  tx: Db,
  args: { branchId: string; accountWorkshopIds: string[]; audit: BranchClosedAudit },
): Promise<BranchReopenRestorePlan> {
  const { branchId } = args
  const plan = planBranchReopenRestores(await readReopenRestoreState(tx, args))
  const result: BranchReopenRestorePlan = { homes: [], links: [], skipped: [...plan.skipped] }
  const homeFrom = new Map<string, string>()
  const failedHomes = new Set<string>()

  for (const home of plan.homes) {
    const { count } = await tx.user.updateMany({
      where: { id: home.userId, workshopId: home.fromWorkshopId, isActive: true, technicianId: null },
      data: { workshopId: branchId, role: home.role },
    })
    if (count === 0) {
      failedHomes.add(home.userId)
      result.skipped.push({ userId: home.userId, kind: "home", reason: "raced" })
    } else {
      result.homes.push(home)
      homeFrom.set(home.userId, branchId)
    }
  }

  for (const link of plan.links) {
    const expectedHome = homeFrom.get(link.userId)
    const applied: { userId: string; teamId?: string; technicianId?: string } = { userId: link.userId }
    if (link.teamId) {
      if (failedHomes.has(link.userId)) {
        result.skipped.push({ userId: link.userId, kind: "team", reason: "home_not_restored" })
      } else {
        const { count } = await tx.user.updateMany({
          where: { id: link.userId, teamId: null, ...(expectedHome ? { workshopId: expectedHome } : { workshopId: { in: args.accountWorkshopIds } }) },
          data: { teamId: link.teamId },
        })
        if (count === 0) result.skipped.push({ userId: link.userId, kind: "team", reason: "raced" })
        else applied.teamId = link.teamId
      }
    }
    if (link.technicianId) {
      if (failedHomes.has(link.userId)) {
        result.skipped.push({ userId: link.userId, kind: "technician", reason: "home_not_restored" })
      } else {
        const { count } = await tx.user.updateMany({
          where: { id: link.userId, technicianId: null, workshopId: branchId },
          data: { technicianId: link.technicianId },
        })
        if (count === 0) result.skipped.push({ userId: link.userId, kind: "technician", reason: "raced" })
        else applied.technicianId = link.technicianId
      }
    }
    if (applied.teamId || applied.technicianId) result.links.push(applied)
  }
  return result
}
