import "server-only"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { countRestoredLinks, parseBranchClosedAudit, planBranchReopenRestores } from "@/lib/branches/reopen-branch"
import {
  activeAccountOwnerWhere,
  lastClosedAudit,
  readReopenRestoreState,
  readSlots,
  type SlotState,
} from "@/lib/branches/reopen-branch-tx"

export { reopenBranchTx } from "@/lib/branches/reopen-branch-tx"
export type { ReopenBranchTxInput, ReopenBranchTxResult } from "@/lib/branches/reopen-branch-tx"

export type BranchReopenPreview = {
  slots: SlotState
  /** Kapatmada pasiflenen ve hâlâ pasif olan, geri açılabilecek kayıtlar. */
  restorable: { memberships: number; users: number; homes: number; links: number }
  /** Hesap atölyesinin aktif sahibi sayısı; 0 ise yeniden açılan şubeye erişecek sahip yoktur (#1216). */
  activeOwners: number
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
  const [membershipRows, users, activeOwners] = await Promise.all([
    parsed.deactivatedMembershipIds.length
      ? prisma.workshopMembership.findMany({
          where: { id: { in: parsed.deactivatedMembershipIds }, workshopId: branchId, isActive: false },
          select: { id: true },
        })
      : [],
    parsed.deactivatedUserIds.length
      ? prisma.user.count({ where: { id: { in: parsed.deactivatedUserIds }, workshopId: branchId, isActive: false } })
      : 0,
    prisma.workshopMembership.count({ where: activeAccountOwnerWhere(account.accountWorkshopId) }),
  ])
  // Aynı planlayıcı, üyelikler geri açılmış sayılarak: iletişim kutusu gerçek sonucu sayar.
  const plan = planBranchReopenRestores(
    await readReopenRestoreState(prisma, {
      branchId,
      accountWorkshopIds: account.workshopIds,
      audit: parsed,
      extraActiveMembershipIds: membershipRows.map((m) => m.id),
    }),
  )
  return {
    slots,
    restorable: { memberships: membershipRows.length, users, homes: plan.homes.length, links: countRestoredLinks(plan.links) },
    activeOwners,
  }
}
