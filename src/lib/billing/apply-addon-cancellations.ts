import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { resolveBillingAccount } from "@/lib/billing/account"
import { lockAccountThenBranchesTx } from "@/lib/billing/account-lock"
import {
  hasDueCancellation,
  parseAddonCancellations,
  planDueCancellations,
  serializeAddonCancellations,
  type AddonCancellationEntry,
} from "@/lib/billing/addon-cancellation"
import type { AddonOrderKey } from "@/lib/billing/addon-pricing"
import { planBranchSlotCancellation } from "@/lib/billing/branch-slots"

/** Json sütun değeri: boş liste `NULL` olarak yazılır (cron süzgeci `not: DbNull`). */
export function addonCancellationsColumn(
  entries: readonly AddonCancellationEntry[],
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return entries.length > 0 ? (serializeAddonCancellations(entries) as unknown as Prisma.InputJsonValue) : Prisma.DbNull
}

/**
 * Vadesi gelmiş ek özellik iptallerini uygular (#1052) — interaktif transaction
 * İÇİNDE çağrılır. Kilit sırası `applyAddonEntitlementsTx` ile aynıdır: önce hesap
 * atölyesi satırı, sonra hesabın tüm satırları sıralı id ile. Anahtar
 * `paidAddons`'tan, özellikleri hesabın tüm atölyelerinin `addons`'undan çıkar;
 * girdi listeden düşer. Vadesi gelmemiş girdi ve iptal listesi olmayan atölye
 * için hiçbir şey yazılmaz.
 *
 * Ek şube girdisi (#1122) özelliği ve anahtarı KAPATMAZ: hesabın ek şube limiti
 * (`extraBranchSlots`) ve ücretli kısmı (`paidBranchSlots`) aynı güncellemede
 * birlikte düşer (`planBranchSlotCancellation`); tanımlı haklar değişmez.
 * Girdi aynı işlemde listeden düştüğü için ikinci çalıştırma bir şey yapmaz.
 */
export async function applyDueAddonCancellationsTx(
  tx: Prisma.TransactionClient,
  accountWorkshopId: string,
  now: Date,
): Promise<{ removedKeys: AddonOrderKey[]; removedBranchSlots: number }> {
  const none = { removedKeys: [] as AddonOrderKey[], removedBranchSlots: 0 }
  // İptal listesi yalnız hesap satırında yaşar. Şube id'si gelirse kilit ALINMADAN
  // çıkılır: önce şubeyi kilitlemek hesap → şubeler sırasını ters çevirir (#1127).
  const head = await tx.workshop.findUnique({
    where: { id: accountWorkshopId },
    select: { id: true, organizationId: true },
  })
  if (!head || !(await resolveBillingAccount(head, tx)).isAccountWorkshop) return none
  await lockAccountThenBranchesTx(tx, accountWorkshopId)
  const account = await tx.workshop.findUnique({
    where: { id: accountWorkshopId },
    select: {
      id: true,
      organizationId: true,
      paidAddons: true,
      addonCancellations: true,
      addons: true,
      extraBranchSlots: true,
      paidBranchSlots: true,
    },
  })
  if (!account || account.addonCancellations === null) return none
  const entries = parseAddonCancellations(account.addonCancellations)
  const plan = planDueCancellations({ entries, now, paidAddons: account.paidAddons })
  if (plan.due.length === 0) return none

  // Kullanım hesap satırı kilidi altında sayılır: şube açma (`POST /api/branches`)
  // aynı satırı kilitler, yani sayım ile limit düşümü arasında şube açılamaz.
  const before = { extraBranchSlots: account.extraBranchSlots, paidBranchSlots: account.paidBranchSlots }
  const branch = plan.dueBranchSlots
    ? await (async () => {
        const used = Math.max(0, (await resolveBillingAccount(account, tx)).openWorkshopIds.length - 1)
        return {
          used,
          ...planBranchSlotCancellation({
            quantity: plan.dueBranchSlots!.quantity,
            extraBranchSlots: account.extraBranchSlots,
            paidBranchSlots: account.paidBranchSlots,
            addons: account.addons,
            used,
          }),
        }
      })()
    : null

  if (plan.removeFeatures.length > 0) {
    const { workshopIds } = await resolveBillingAccount(account, tx)
    await lockAccountThenBranchesTx(tx, account.id, workshopIds)
    const targets = await tx.workshop.findMany({
      where: { id: { in: workshopIds } },
      select: { id: true, addons: true },
    })
    const removed = new Set<string>(plan.removeFeatures)
    for (const w of targets) {
      if (!w.addons.some((f) => removed.has(f))) continue
      await tx.workshop.update({
        where: { id: w.id },
        data: { addons: w.addons.filter((f) => !removed.has(f)) },
      })
    }
  }

  const removeKeys = new Set<string>(plan.removeKeys)
  await tx.workshop.update({
    where: { id: account.id },
    data: {
      paidAddons: account.paidAddons.filter((k) => !removeKeys.has(k)),
      addonCancellations: addonCancellationsColumn(plan.remaining),
      ...(branch && branch.applied > 0
        ? { extraBranchSlots: branch.extraBranchSlots, paidBranchSlots: branch.paidBranchSlots }
        : {}),
    },
  })
  // `AuditLogAction` transaction dışında yazar; yazım ile kayıt atomik kalsın.
  for (const entry of plan.due) {
    const metadata =
      branch && entry === plan.dueBranchSlots
        ? {
            key: entry.key,
            quantity: entry.quantity,
            appliedQuantity: branch.applied,
            extraBranchSlots: { before: before.extraBranchSlots, after: branch.extraBranchSlots },
            paidBranchSlots: { before: before.paidBranchSlots, after: branch.paidBranchSlots },
            used: branch.used,
            effectiveAt: entry.effectiveAt.toISOString(),
            requestedAt: entry.requestedAt.toISOString(),
            requestedByUserId: entry.requestedByUserId,
            applied: branch.applied > 0,
          }
        : {
            key: entry.key,
            effectiveAt: entry.effectiveAt.toISOString(),
            requestedAt: entry.requestedAt.toISOString(),
            requestedByUserId: entry.requestedByUserId,
            applied: removeKeys.has(entry.key),
            removedFeatures: plan.removedFeaturesByKey[entry.key] ?? [],
          }
    await tx.auditLog.create({
      data: {
        workshopId: account.id,
        actorUserId: null,
        entityType: "Workshop",
        entityId: account.id,
        action: "billing_addon_cancellation_applied",
        metadataJson: JSON.stringify(metadata),
      },
    })
  }
  return { removedKeys: plan.removeKeys, removedBranchSlots: branch?.applied ?? 0 }
}

/**
 * `where` kapsamındaki atölyelerde vadesi gelmiş iptalleri uygular; her hesap
 * kendi transaction'ında. Faturalama action'ları (oturumdaki hesap) ve cron
 * (tüm müşteri atölyeleri) paylaşır. Bir hesaptaki hata ötekileri durdurmaz.
 */
export async function applyDueAddonCancellations(
  where: Prisma.WorkshopWhereInput,
  now: Date = new Date(),
): Promise<{ accounts: number; keys: number; errors: string[] }> {
  const rows = await prisma.workshop.findMany({
    where: { ...where, addonCancellations: { not: Prisma.DbNull } },
    select: { id: true, addonCancellations: true },
  })
  const result = { accounts: 0, keys: 0, errors: [] as string[] }
  for (const row of rows) {
    if (!hasDueCancellation(row.addonCancellations, now)) continue
    try {
      const { removedKeys, removedBranchSlots } = await prisma.$transaction((tx) =>
        applyDueAddonCancellationsTx(tx, row.id, now),
      )
      result.accounts++
      // Ek şube iptali anahtar kapatmaz; uygulanan bir hak düşümü de bir kalem sayılır.
      result.keys += removedKeys.length + (removedBranchSlots > 0 ? 1 : 0)
    } catch (err) {
      result.errors.push(`${row.id}: ${err instanceof Error ? err.message : "Bilinmeyen hata"}`)
    }
  }
  return result
}

/**
 * Oturumdaki hesap atölyesinde vadesi gelmiş iptalleri uygular ve satırın ek
 * özellik alanlarını taze döndürür (#1052). Faturalama action'ları fiyatlamayı
 * ve "sahip" denetimini bununla yapar; bayat satır kapanmış özelliği sayardı.
 * Ek şube hak sayaçları da tazelenir (#1122): yenileme kalemi onlardan fiyatlanır.
 */
export async function withDueAddonCancellationsApplied<
  W extends {
    id: string
    addons: string[]
    paidAddons: string[]
    addonCancellations: unknown
    extraBranchSlots: number
    paidBranchSlots: number
  },
>(workshop: W, now: Date = new Date()): Promise<W> {
  const applied = await applyDueAddonCancellations({ id: workshop.id }, now)
  if (applied.accounts === 0) return workshop
  const fresh = await prisma.workshop.findUnique({
    where: { id: workshop.id },
    select: { addons: true, paidAddons: true, addonCancellations: true, extraBranchSlots: true, paidBranchSlots: true },
  })
  return fresh
    ? {
        ...workshop,
        addons: fresh.addons,
        paidAddons: fresh.paidAddons,
        addonCancellations: fresh.addonCancellations,
        extraBranchSlots: fresh.extraBranchSlots,
        paidBranchSlots: fresh.paidBranchSlots,
      }
    : workshop
}
