import { Prisma, type BillingOrder } from "@prisma/client"
import { AuditLogAction } from "@/lib/audit"
import { prisma } from "@/lib/db"
import { addonFeaturesFor, isPerBranchAddon, parseAddonOrderLines, type AddonOrderKey } from "@/lib/billing/addon-pricing"
import { resolveBillingAccount } from "@/lib/billing/account"
import { applyPurchasedBranchSlots } from "@/lib/billing/branch-slots"
import { parseAddonCancellations } from "@/lib/billing/addon-cancellation"
import { addonCancellationsColumn } from "@/lib/billing/apply-addon-cancellations"
import { lockAccountOfWorkshopTx, lockAccountThenBranchesTx } from "@/lib/billing/account-lock"
import { getSeatLimit, normalizeAddons } from "@/lib/plan"
import type { ActivateBillingOrderOpts } from "@/lib/billing/activate"


type Result =
  | { ok: true; seatAdjustment: { limit: number; deactivatedUsers: number; deactivatedTechnicians: number; revokedInvites: number } }
  | { ok: false; error: string }

/**
 * Anahtarların özelliklerini hesabın tüm atölyelerine yazar ve hesap
 * atölyesinde `paidAddons`'a ekler. Önce hesap satırı, sonra şube
 * satırları sıralı id ile kilitlenir (`account-lock.ts`, kilit sırası sabit).
 * Ek özellik siparişi (#829) ve ek özellik taşıyan paket siparişi (#1049) paylaşır.
 *
 * `branchSlotsDelta > 0` (ek özellik siparişi, #1087; ve ilk satın alma, #1121 —
 * paket siparişinin `billingSnapshot.addedBranchSlots` işareti): hak sütunları
 * kilitli hesap satırından, aynı güncellemede okunup artırılır. İşaretsiz paket
 * yenilemesi bunu vermez — yenileme hak eklemez, yalnız mevcut ücretli hakları tahsil eder.
 */
export async function applyAddonEntitlementsTx(
  tx: Prisma.TransactionClient,
  account: { id: string; organizationId: string | null; paidAddons: string[] },
  keys: readonly AddonOrderKey[],
  opts?: { branchSlotsDelta?: number },
): Promise<{ slotsClamped: boolean }> {
  const { accountWorkshopId, workshopIds } = await resolveBillingAccount(account, tx)
  // Şube satırları da kilitlenir (sıralı id): eşzamanlı yazımlar okunan `addons`
  // üzerinden birbirini ezmesin.
  await lockAccountThenBranchesTx(tx, accountWorkshopId, workshopIds)
  const targets = await tx.workshop.findMany({
    where: { id: { in: workshopIds } },
    select: { id: true, addons: true, addonCancellations: true },
  })
  const granted = addonFeaturesFor(keys)
  for (const w of targets) {
    await tx.workshop.update({
      where: { id: w.id },
      data: { addons: normalizeAddons([...w.addons, ...granted]) },
    })
  }
  const delta = opts?.branchSlotsDelta ?? 0
  let slots: { extraBranchSlots: number; paidBranchSlots: number } | null = null
  let slotsClamped = false
  if (delta > 0) {
    // Kilit alınmış satırdan taze okuma: çift callback'te üst üste yazım olmaz.
    const fresh = await tx.workshop.findUnique({
      where: { id: account.id },
      select: { extraBranchSlots: true, paidBranchSlots: true },
    })
    if (!fresh) throw new Error("WORKSHOP_MISSING")
    const next = applyPurchasedBranchSlots({ extra: fresh.extraBranchSlots, paid: fresh.paidBranchSlots, delta })
    slots = { extraBranchSlots: next.extraBranchSlots, paidBranchSlots: next.paidBranchSlots }
    slotsClamped = next.clamped
  }
  // #1052: ödenmiş kalem, aynı anahtarın bekleyen dönem sonu iptalini geçersiz kılar.
  // Ek şube girdisi (#1122) HARİÇ: o adetlidir; yenileme kalemi zaten ücretli hak eksi
  // iptal adedi olarak kesilir (`effectivePaidBranchSlots`) ve girdi dönem sonunda uygulanır.
  const cancellations = parseAddonCancellations(targets.find((w) => w.id === account.id)?.addonCancellations)
  const keptCancellations = cancellations.filter((e) => isPerBranchAddon(e.key) || !keys.includes(e.key))
  await tx.workshop.update({
    where: { id: account.id },
    data: {
      paidAddons: [...new Set([...account.paidAddons, ...keys])],
      ...(slots ?? {}),
      ...(keptCancellations.length !== cancellations.length
        ? { addonCancellations: addonCancellationsColumn(keptCancellations) }
        : {}),
    },
  })
  return { slotsClamped }
}

/**
 * Ek özellik siparişini etkinleştirir (#829). Paket aktivasyonuyla aynı
 * talep (claim) korumasını kullanır: hesap atölyesi satırı kilitlenir,
 * `pending_payment → confirmed` geçişi tek seferliktir. Paketi, dönem sonunu
 * ve koltukları DEĞİŞTİRMEZ; yalnız hesabın tüm atölyelerinin `addons`'una
 * yazar ve hesap atölyesinde satın alınan anahtarları `paidAddons`'ta tutar.
 */
export async function activateAddonOrder(
  order: BillingOrder,
  opts: ActivateBillingOrderOpts,
): Promise<Result> {
  const lines = parseAddonOrderLines(order.addonLines)
  if (lines.length === 0) return { ok: false, error: "Sipariş kalemleri okunamadı." }
  const keys = lines.map((l) => l.key)
  const branchSlotsDelta = lines.reduce((sum, l) => sum + (isPerBranchAddon(l.key) ? l.quantity : 0), 0)
  const now = new Date()
  let periodEnd: Date
  let seatLimit = 0
  let slotsClamped = false

  try {
    periodEnd = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await lockAccountOfWorkshopTx(tx, order.workshopId)
      const account = await tx.workshop.findUnique({
        where: { id: order.workshopId },
        select: { id: true, organizationId: true, currentPeriodEnd: true, paidAddons: true, planTier: true, extraSeats: true },
      })
      if (!account) throw new Error("WORKSHOP_MISSING")
      seatLimit = getSeatLimit(account.planTier, account.extraSeats)
      const end = account.currentPeriodEnd
      if (!end || end.getTime() <= now.getTime()) throw new Error("PERIOD_ENDED")

      const claimed = await tx.billingOrder.updateMany({
        where: { id: order.id, status: "pending_payment" },
        data: {
          status: "confirmed",
          confirmedAt: now,
          confirmedByEmail: opts.confirmedByEmail,
          periodStart: now,
          periodEnd: end,
        },
      })
      if (claimed.count === 0) throw new Error("ALREADY_PROCESSED")

      slotsClamped = (await applyAddonEntitlementsTx(tx, account, keys, { branchSlotsDelta })).slotsClamped
      return end
    })
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === "ALREADY_PROCESSED") return { ok: false, error: "Bu sipariş zaten işlenmiş." }
      if (err.message === "PERIOD_ENDED") {
        return { ok: false, error: "Paket döneminiz sona ermiş; ek özellik etkinleştirilemez." }
      }
    }
    console.error("[activateAddonOrder] failed:", err instanceof Error ? err.message : err)
    return { ok: false, error: "İşlem başarısız. Lütfen tekrar deneyin." }
  }

  await AuditLogAction(
    order.workshopId,
    opts.actorUserId ?? undefined,
    "BillingOrder",
    order.id,
    "billing_addon_order_confirmed",
    JSON.stringify({
      keys,
      branchSlotsDelta,
      slotsClamped,
      cycle: order.billingCycle,
      amountMinor: order.amountMinor,
      periodEnd: periodEnd.toISOString(),
      actor: opts.actor,
    }),
  )
  return { ok: true, seatAdjustment: { limit: seatLimit, deactivatedUsers: 0, deactivatedTechnicians: 0, revokedInvites: 0 } }
}
