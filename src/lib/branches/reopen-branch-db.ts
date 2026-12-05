import "server-only"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { parseBranchClosedAudit } from "@/lib/branches/reopen-branch"
import {
  activeAccountOwnerWhere,
  lastClosedAudit,
  readSlots,
  type SlotState,
} from "@/lib/branches/reopen-branch-tx"

export { reopenBranchTx } from "@/lib/branches/reopen-branch-tx"
export type { ReopenBranchTxInput, ReopenBranchTxResult } from "@/lib/branches/reopen-branch-tx"

export type BranchReopenPreview = {
  slots: SlotState
  /** Kapatmada pasiflenen ve hâlâ pasif olan, geri açılabilecek kayıtlar. */
  restorable: { memberships: number; users: number }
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
  const [memberships, users, activeOwners] = await Promise.all([
    parsed.deactivatedMembershipIds.length
      ? prisma.workshopMembership.count({
          where: { id: { in: parsed.deactivatedMembershipIds }, workshopId: branchId, isActive: false },
        })
      : 0,
    parsed.deactivatedUserIds.length
      ? prisma.user.count({ where: { id: { in: parsed.deactivatedUserIds }, workshopId: branchId, isActive: false } })
      : 0,
    prisma.workshopMembership.count({ where: activeAccountOwnerWhere(account.accountWorkshopId) }),
  ])
  return { slots, restorable: { memberships, users }, activeOwners }
}
