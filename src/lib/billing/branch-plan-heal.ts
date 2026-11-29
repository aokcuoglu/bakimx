import type { Prisma } from "@prisma/client"
import {
  BRANCH_PLAN_HEALED_ACTION,
  planBranchHeal,
  type BranchHealSkipReason,
  type BranchInheritedField,
} from "./branch-lapse"
import { BRANCH_INHERITED_PLAN_FIELDS, findAccountIdTx } from "./branch-plan-sync"

export type BranchHealSource = "app_layout" | "onboarding_layout" | "checkout" | "branch_switch" | "cli"

export type BranchHealResult =
  | { healed: true; accountWorkshopId: string; changed: BranchInheritedField[] }
  | { healed: false; reason: BranchHealSkipReason | "no_organization" | "not_customer" | "write_missed" }

/**
 * Çağıranın "şube artık erişimde" sayacağı sonuç (#1108). Eşzamanlı iki istekte
 * (iki sekme, çift tık) kaybeden taraf kilidi bekler, yeniden okur ve şubeyi
 * kazananın onardığı hâlde bulur → `not_lapsed`. Bu da başarıdır; aksi hâlde
 * çağıran bayat "kaymış" bilgisiyle teknisyeni oturumdan atar ya da 409 döner.
 */
export function branchHealSucceeded(result: BranchHealResult): boolean {
  return result.healed || result.reason === "not_lapsed"
}

const PLAN_SELECT = {
  organizationId: true,
  kind: true,
  approvalStatus: true,
  liteFreeGrantedAt: true,
  ...Object.fromEntries(BRANCH_INHERITED_PLAN_FIELDS.map((f) => [f, true])),
} as { organizationId: true; kind: true; approvalStatus: true; liteFreeGrantedAt: true } & Record<
  BranchInheritedField,
  true
>

/**
 * Hesap aktifken dönemi hesaptan kaymış TEK şubeyi, hesap satırından türeterek
 * onarır (#1108). Hesap satırı sonra şube satırı kilitlenir (aktivasyon/admin
 * yollarıyla aynı sıra) ve her ikisi kilit altında yeniden okunur. Yazım id +
 * organizationId + kind ile sınırlıdır; hesap bitmişse hiçbir şey yazılmaz.
 * Hesap atölyesi yalnız sunucuda, kuruluş + `customer` türünden çözülür.
 */
export async function healLapsedBranchTx(
  tx: Prisma.TransactionClient,
  branchId: string,
  opts: { actorUserId: string | null; source: BranchHealSource },
): Promise<BranchHealResult> {
  const head = await tx.workshop.findUnique({
    where: { id: branchId },
    select: { organizationId: true, kind: true },
  })
  if (!head?.organizationId) return { healed: false, reason: "no_organization" }
  if (head.kind !== "customer") return { healed: false, reason: "not_customer" }

  const accountId = await findAccountIdTx(tx, branchId)
  if (!accountId) return { healed: false, reason: "account_missing" }
  if (accountId === branchId) return { healed: false, reason: "account_workshop" }

  await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${accountId} FOR UPDATE`
  await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${branchId} FOR UPDATE`

  const [branch, account] = await Promise.all([
    tx.workshop.findUnique({ where: { id: branchId }, select: PLAN_SELECT }),
    tx.workshop.findUnique({ where: { id: accountId }, select: PLAN_SELECT }),
  ])
  if (!branch || !account) return { healed: false, reason: "account_missing" }
  if (branch.organizationId !== head.organizationId || account.organizationId !== head.organizationId) {
    return { healed: false, reason: "account_missing" }
  }

  const decision = planBranchHeal({ isAccountWorkshop: false, branch, account })
  if (!decision.heal) return { healed: false, reason: decision.reason }

  const written = await tx.workshop.updateMany({
    where: { id: branchId, organizationId: head.organizationId, kind: "customer" },
    data: decision.data,
  })
  if (written.count !== 1) return { healed: false, reason: "write_missed" }

  const before: Record<string, unknown> = {}
  const after: Record<string, unknown> = {}
  for (const field of decision.changed) {
    before[field] = branch[field]
    after[field] = decision.data[field]
  }
  await tx.auditLog.create({
    data: {
      workshopId: branchId,
      actorUserId: opts.actorUserId,
      entityType: "Workshop",
      entityId: branchId,
      action: BRANCH_PLAN_HEALED_ACTION,
      metadataJson: JSON.stringify({ accountWorkshopId: accountId, source: opts.source, before, after }),
    },
  })
  return { healed: true, accountWorkshopId: accountId, changed: decision.changed }
}
