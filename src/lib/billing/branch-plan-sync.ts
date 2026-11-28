import type { Prisma } from "@prisma/client"
import { pickAccountWorkshopId } from "./account-pick"

/**
 * Şubelerin hesap atölyesinden devraldığı paket/dönem alanları (#1050).
 * `approvalStatus`, `extraSeats`, `liteFreeGrantedAt` ve `addons` BİLİNÇLİ
 * olarak dışarıda: koltuk atölye başınadır, ek özellikler kendi fan-out'unu
 * (`applyAddonEntitlementsTx`) kullanır.
 */
export const BRANCH_INHERITED_PLAN_FIELDS = [
  "planTier",
  "subscriptionStatus",
  "billingCycle",
  "currentPeriodEnd",
  "trialStartedAt",
  "trialEndsAt",
] as const

/**
 * Hesap atölyesinin paket alanlarını kuruluşun diğer müşteri atölyelerine yazar.
 * Çağıran, hesap atölyesi satırını transaction içinde kilitlemiş olmalıdır.
 * Kuruluşsuz atölyede no-op.
 */
export async function syncBranchPlanFromAccountTx(
  tx: Prisma.TransactionClient,
  accountWorkshopId: string,
): Promise<number> {
  const account = await tx.workshop.findUnique({
    where: { id: accountWorkshopId },
    select: {
      organizationId: true,
      planTier: true,
      subscriptionStatus: true,
      billingCycle: true,
      currentPeriodEnd: true,
      trialStartedAt: true,
      trialEndsAt: true,
    },
  })
  if (!account || !account.organizationId) return 0
  const { organizationId, ...fields } = account
  const result = await tx.workshop.updateMany({
    where: { organizationId, kind: "customer", id: { not: accountWorkshopId } },
    data: fields,
  })
  return result.count
}

/**
 * `workshopId` kendi kuruluşunun hesap atölyesiyse paket alanlarını şubelere yayar;
 * şube (ya da kuruluşsuz atölye) ise hiçbir şey yapmaz. Plan yazan her yol
 * (aktivasyon, admin, CLI) transaction içinde yazımdan SONRA bunu çağırır.
 */
export async function syncBranchPlanIfAccountTx(tx: Prisma.TransactionClient, workshopId: string): Promise<number> {
  const self = await tx.workshop.findUnique({ where: { id: workshopId }, select: { organizationId: true } })
  if (!self?.organizationId) return 0
  const rows = await tx.workshop.findMany({
    where: { organizationId: self.organizationId, kind: "customer" },
    select: { id: true, createdAt: true },
  })
  if (rows.length === 0 || pickAccountWorkshopId(rows) !== workshopId) return 0
  return syncBranchPlanFromAccountTx(tx, workshopId)
}
