import { Prisma } from "@prisma/client"
import { lockAccountThenBranchesTx } from "../billing/account-lock"
import { pickAccountWorkshopId } from "../billing/account-pick"
import { parseAddonCancellations, serializeAddonCancellations } from "../billing/addon-cancellation"
import { pruneMootAddonCancellations } from "../billing/admin-addon-cancellations"
import { normalizeAddons } from "../plan"
import { planAddonFanOut, resolveAddonTargets, type AddonFanOutPlan, type AddonTargetClient } from "./addon-targets"
import { planPaidAddonsAfterAdminChange, type PaidAddonsClient } from "./paid-addons-sync"

export type ApplyAdminAddonsResult =
  | { status: "not_found" }
  | { status: "noop"; plan: AddonFanOutPlan }
  | { status: "ok"; plan: AddonFanOutPlan; paidAddonsRemoved: string[] | null; accountId: string }

/**
 * Admin ek özellik yazımı (#827/#829/#1049) — interaktif transaction İÇİNDE çağrılır.
 * Kilit sırası aktivasyonla (`activate.ts`, `applyAddonEntitlementsTx`) aynıdır:
 * önce hesap atölyesi satırı, sonra organizasyonun kalan müşteri satırları sıralı
 * id ile. Hedefler ve `paidAddons` kilitten SONRA okunur; böylece eşzamanlı bir
 * yenileme/aktivasyon yazımı ezilmez, ölü okuma üzerinden yazılmaz.
 */
export async function applyAdminAddonsTx(
  tx: Prisma.TransactionClient,
  input: { workshopId: string; next: readonly string[]; actorUserId: string | null; source?: string },
): Promise<ApplyAdminAddonsResult> {
  const self = await tx.workshop.findFirst({
    where: { id: input.workshopId, kind: "customer" },
    select: { id: true, organizationId: true },
  })
  if (!self) return { status: "not_found" }
  const rows = self.organizationId
    ? await tx.workshop.findMany({
        where: { organizationId: self.organizationId, kind: "customer" },
        select: { id: true, createdAt: true },
      })
    : []
  const pool = rows.length > 0 ? rows : [{ id: self.id, createdAt: new Date(0) }]
  const accountId = pickAccountWorkshopId(pool)
  await lockAccountThenBranchesTx(tx, accountId, pool.map((r) => r.id))

  const targets = await resolveAddonTargets(tx as unknown as AddonTargetClient, input.workshopId)
  if (!targets) return { status: "not_found" }
  const next = normalizeAddons(input.next)
  const plan = planAddonFanOut(targets, next)
  if (plan.noop) return { status: "noop", plan }

  // Çoklu şube kapatılırsa ücretli hak sayısı sıfırlanır (sonraki yenileme ek şube
  // tahsil etmez, #1087); tanımlı limit (`extraBranchSlots`) olduğu gibi kalır.
  // `paidAddons` değişiminden bağımsızdır.
  const accountRow = await tx.workshop.findUnique({
    where: { id: accountId },
    select: { paidAddons: true, paidBranchSlots: true, extraBranchSlots: true, addonCancellations: true },
  })
  const paidBranchSlotsRemoved = !next.includes("multiBranch") && accountRow ? accountRow.paidBranchSlots : 0

  // Satın alınmış anahtarın özelliği kapatılırsa sonraki yenilemede tahsil edilmez (#1049).
  // `paid.accountId` aynı havuzdan aynı seçimle (`pickAccountWorkshopId`) çözülür, yani `accountId`'dir.
  const paid = await planPaidAddonsAfterAdminChange(tx as unknown as PaidAddonsClient, input.workshopId, next)
  await tx.workshop.updateMany({ where: { id: { in: plan.workshopIds }, kind: "customer" }, data: { addons: next } })

  // #1052/#1174: yazımdan SONRAKİ değerlerle anlamsızlaşan dönem sonu iptalleri düşer
  // ya da kırpılır — `paidAddons`'tan çıkan anahtar, kapanan çoklu şube, azalan
  // ücretli hak. Vadesi geçmiş ama geçerli girdiye dokunulmaz.
  const prune = accountRow
    ? pruneMootAddonCancellations({
        entries: parseAddonCancellations(accountRow.addonCancellations),
        paidAddons: paid ? paid.paidAddons : accountRow.paidAddons,
        addons: next,
        extraBranchSlots: accountRow.extraBranchSlots,
        paidBranchSlots: paidBranchSlotsRemoved > 0 ? 0 : accountRow.paidBranchSlots,
      })
    : null
  // Hesap satırına tek yazım: değişmeyen sütun yazılmaz.
  const accountData: Prisma.WorkshopUpdateInput = {
    ...(paid ? { paidAddons: paid.paidAddons } : {}),
    ...(paidBranchSlotsRemoved > 0 ? { paidBranchSlots: 0 } : {}),
    ...(prune?.changed
      ? {
          addonCancellations:
            prune.kept.length > 0
              ? (serializeAddonCancellations(prune.kept) as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
        }
      : {}),
  }
  if (Object.keys(accountData).length > 0) {
    await tx.workshop.update({ where: { id: accountId }, data: accountData })
  }
  const cancellationsPruned = prune?.changed
    ? {
        dropped: serializeAddonCancellations(prune.dropped),
        ...(prune.branchSlot ? { branchSlotCancellation: prune.branchSlot } : {}),
      }
    : null
  // `AuditLogAction` tek satır yazar; yazım + şube başına kayıt atomik olmalı,
  // bu yüzden aynı şemayla doğrudan `auditLog.create` kullanılır.
  for (const { id, diff } of plan.entries) {
    await tx.auditLog.create({
      data: {
        workshopId: id,
        actorUserId: input.actorUserId,
        entityType: "Workshop",
        entityId: id,
        action: "admin_addons_set",
        metadataJson: JSON.stringify({
          ...diff,
          ...(plan.workshopIds.length > 1 ? { workshopIds: plan.workshopIds } : {}),
          ...(paid && id === accountId ? { paidAddonsRemoved: paid.removed } : {}),
          ...(paidBranchSlotsRemoved > 0 && id === accountId ? { paidBranchSlotsRemoved } : {}),
          ...(cancellationsPruned && id === accountId ? { cancellationsPruned } : {}),
          ...(input.source ? { source: input.source } : {}),
        }),
      },
    })
  }
  return { status: "ok", plan, paidAddonsRemoved: paid?.removed ?? null, accountId }
}
