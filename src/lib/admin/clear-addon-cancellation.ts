// Saf-ish (veritabanı istemcisini çağırandan alır): scripts/ de içe aktarabilsin diye yalnız göreli içe aktarım.
import type { Prisma } from "@prisma/client"
import { lockAccountThenBranchesTx } from "../billing/account-lock"
import { pickAccountWorkshopId } from "../billing/account-pick"
import {
  ADDON_CANCEL_ERRORS,
  parseAddonCancellations,
  serializeAddonCancellations,
} from "../billing/addon-cancellation"
import { addonCancellationsColumn } from "../billing/addon-cancellations-column"
import { buildAdminAddonCancellationRows, type AdminAddonCancellationRow } from "../billing/admin-addon-cancellations"

export const CLEAR_CANCELLATION_PENDING_PAYMENT_ERROR =
  "Bekleyen bir ödeme varken iptal kaldırılamaz; önce siparişi sonuçlandırın."

export type ClearAddonCancellationResult =
  | {
      ok: true
      accountWorkshopId: string
      /** Kaldırılan girdinin satırı (durum dahil); durum `moot` ise kiracıya bildirim gitmez. */
      row: AdminAddonCancellationRow
      periodEnd: Date | null
    }
  | { ok: false; error: string }

/**
 * Hesabın bekleyen dönem sonu iptalini kaldırır (#1174 / #1194). Admin paneli ve
 * CLI aynı gövdeyi kullanır: hesap → şube kilit sırası (#1127), hesabın TÜM
 * atölyelerinde bekleyen ödeme reddi, girdinin çıkarılması (liste boşalırsa
 * sütun NULL olur) ve aynı işlemde denetim kaydı. Süresi dolmuş siparişi serbest
 * bırakmak çağıranın işidir (veritabanı istemcisine bağlı, burada içe aktarılamaz).
 */
export async function clearAddonCancellationTx(
  tx: Prisma.TransactionClient,
  i: { workshopId: string; key: string; actorUserId: string | null; source: "admin" | "cli"; now: Date },
): Promise<ClearAddonCancellationResult> {
  const self = await tx.workshop.findFirst({
    where: { id: i.workshopId, kind: "customer" },
    select: { id: true, organizationId: true },
  })
  if (!self) return { ok: false, error: "İş yeri bulunamadı." }
  const orgRows = self.organizationId
    ? await tx.workshop.findMany({
        where: { organizationId: self.organizationId, kind: "customer" },
        select: { id: true, createdAt: true },
      })
    : []
  const accountWorkshopId = orgRows.length > 0 ? pickAccountWorkshopId(orgRows) : self.id
  const workshopIds = orgRows.length > 0 ? orgRows.map((r) => r.id) : [self.id]
  await lockAccountThenBranchesTx(tx, accountWorkshopId)
  const account = await tx.workshop.findUnique({
    where: { id: accountWorkshopId },
    select: {
      addonCancellations: true,
      currentPeriodEnd: true,
      paidAddons: true,
      addons: true,
      extraBranchSlots: true,
      paidBranchSlots: true,
    },
  })
  if (!account) return { ok: false, error: "İş yeri bulunamadı." }
  const entries = parseAddonCancellations(account.addonCancellations)
  const entry = entries.find((e) => e.key === i.key)
  if (!entry) return { ok: false, error: ADDON_CANCEL_ERRORS.not_cancelled }
  const pendingOrders = await tx.billingOrder.count({
    where: { workshopId: { in: workshopIds }, status: "pending_payment" },
  })
  if (pendingOrders > 0) return { ok: false, error: CLEAR_CANCELLATION_PENDING_PAYMENT_ERROR }
  const row = buildAdminAddonCancellationRows({
    addonCancellations: account.addonCancellations,
    paidAddons: account.paidAddons,
    addons: account.addons,
    extraBranchSlots: account.extraBranchSlots,
    paidBranchSlots: account.paidBranchSlots,
    currentPeriodEnd: account.currentPeriodEnd,
    now: i.now,
  }).find((r) => r.key === i.key)
  if (!row) return { ok: false, error: ADDON_CANCEL_ERRORS.not_cancelled }
  await tx.workshop.update({
    where: { id: accountWorkshopId },
    data: { addonCancellations: addonCancellationsColumn(entries.filter((e) => e !== entry)) },
  })
  // `AuditLogAction` transaction dışında yazar; yazım ile kayıt atomik kalsın.
  await tx.auditLog.create({
    data: {
      workshopId: accountWorkshopId,
      actorUserId: i.actorUserId,
      entityType: "Workshop",
      entityId: accountWorkshopId,
      action: "admin_addon_cancellation_cleared",
      metadataJson: JSON.stringify({
        ...serializeAddonCancellations([entry])[0],
        state: row.state,
        effectiveQuantity: row.effectiveQuantity,
        due: entry.effectiveAt.getTime() <= i.now.getTime(),
        periodExtended: row.periodExtended,
        currentPeriodEnd: account.currentPeriodEnd?.toISOString() ?? null,
        targetWorkshopId: i.workshopId,
        ...(i.source === "cli" ? { source: "cli" } : {}),
      }),
    },
  })
  return { ok: true, accountWorkshopId, row, periodEnd: account.currentPeriodEnd }
}
