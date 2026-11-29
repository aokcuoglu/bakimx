"use server"

import { revalidatePath } from "next/cache"
import type { Prisma } from "@prisma/client"
import { requireWritableWorkshop } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { resolveBillingAccount } from "@/lib/billing/account"
import { addonFeaturesFor, evaluateAddonOrderEligibility, priceAddonOrder } from "@/lib/billing/addon-pricing"
import { generateOrderReference } from "@/lib/billing/reference"
import { createBillingTaxSnapshot } from "@/lib/billing/tax"
import { hasWorkshopFeature } from "@/lib/plan"
import { releaseExpiredAddonOrders } from "@/lib/billing/release-expired-addon-orders"
import { addonCancelSchema, addonOrderSchema } from "@/lib/validations/addon-order"
import {
  evaluateAddonCancelEligibility,
  evaluateAddonResumeEligibility,
  parseAddonCancellations,
} from "@/lib/billing/addon-cancellation"
import { addonCancellationsColumn, applyDueAddonCancellations } from "@/lib/billing/apply-addon-cancellations"

export type CreateAddonOrderInput = {
  items: { key: string; quantity: number }[]
  method?: string
  invoiceTitle: string
  taxNumber: string
  taxOffice?: string
}

export type CreateAddonOrderResult =
  | { ok: true; reference: string; amountMinor: number; method: "card" | "havale" }
  | { ok: false; error: string }

/**
 * Açık ücretli dönemde ek özellik siparişi (#829). Yalnız oturumdaki atölye,
 * yalnız hesap (ana) atölyesi; tutar sunucuda `priceAddonOrder` ile hesaplanır.
 * Paket yazma kilidi (`requireWritableWorkshop`) bilerek aktif: dönemi bitmiş
 * atölye ek özellik alamaz, önce paketi yenilemelidir.
 */
export async function createAddonOrder(input: CreateAddonOrderInput): Promise<CreateAddonOrderResult> {
  const { user, workshop: sessionWorkshop } = await requireWritableWorkshop("billing.manage")

  const parsed = addonOrderSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const data = parsed.data

  const account = await resolveBillingAccount(sessionWorkshop)
  const now = new Date()
  // #1052: vadesi gelmiş dönem sonu iptali önce uygulanır; kapanan ek özellik
  // "sahip" sayılmasın diye özellik listesi taze okunur.
  const workshop = account.isAccountWorkshop
    ? await withDueAddonCancellationsApplied(sessionWorkshop, now)
    : sessionWorkshop
  const periodEnd = workshop.currentPeriodEnd

  const pendingScope = { OR: [{ workshopId: workshop.id }, { workshop: { taxNumber: data.taxNumber } }] }
  await releaseExpiredAddonOrders(pendingScope, now)
  const duplicatePending = await prisma.billingOrder.findFirst({
    where: { status: "pending_payment", ...pendingScope },
    select: { workshopId: true },
  })

  const eligibility = evaluateAddonOrderEligibility({
    isAccountWorkshop: account.isAccountWorkshop,
    subscriptionStatus: workshop.subscriptionStatus,
    currentPeriodEnd: periodEnd,
    now,
    extraBranchSlots: workshop.extraBranchSlots,
    items: data.items.map((item) => ({
      key: item.key,
      quantity: item.quantity,
      owned: addonFeaturesFor([item.key]).every((f) => hasWorkshopFeature(workshop, f)),
    })),
    pending: duplicatePending ? (duplicatePending.workshopId === workshop.id ? "own" : "tax") : null,
  })
  if (!eligibility.ok || !periodEnd) {
    return { ok: false, error: eligibility.ok ? "Geçersiz bilgiler" : eligibility.error }
  }

  const cycle = workshop.billingCycle ?? "monthly"
  const priced = priceAddonOrder({ items: data.items, cycle, currentPeriodEnd: periodEnd, now })
  const amountMinor = priced.amountMinor
  const taxSnapshot = createBillingTaxSnapshot(amountMinor)
  const billingSnapshot = {
    invoiceTitle: data.invoiceTitle,
    taxNumber: data.taxNumber,
    taxOffice: data.taxOffice ?? "",
    name: workshop.name,
    address: workshop.address,
    email: workshop.email,
    phone: workshop.phone,
    fullCycleAmountMinor: priced.fullCycleAmountMinor,
  }
  const addonLines = priced.lines as unknown as Prisma.InputJsonValue

  for (let attempt = 0; attempt < 5; attempt++) {
    const reference = generateOrderReference()
    try {
      await prisma.$transaction(async (tx) => {
        await tx.workshop.update({
          where: { id: workshop.id },
          data: {
            invoiceTitle: data.invoiceTitle,
            taxNumber: data.taxNumber,
            taxOffice: data.taxOffice || null,
          },
        })
        await tx.billingOrder.create({
          data: {
            workshopId: workshop.id,
            type: "addon",
            planTier: workshop.planTier,
            previousPlanTier: null,
            billingCycle: cycle,
            amountMinor,
            ...taxSnapshot,
            status: "pending_payment",
            method: data.method,
            reference,
            billingSnapshot,
            addonLines,
          },
        })
      })

      await AuditLogAction(
        workshop.id,
        user.id,
        "BillingOrder",
        reference,
        "billing_addon_order_created",
        JSON.stringify({
          items: priced.lines.map((l) => ({ key: l.key, quantity: l.quantity, amountMinor: l.amountMinor })),
          cycle,
          amountMinor,
          netAmountMinor: taxSnapshot.netAmountMinor,
          method: data.method,
        }),
      )
      revalidatePath("/settings/plans")
      revalidatePath("/settings/billing")
      revalidatePath("/admin")
      return { ok: true, reference, amountMinor, method: data.method }
    } catch (err) {
      if ((err as { code?: string })?.code === "P2002") continue
      console.error("[createAddonOrder] failed:", err)
      return { ok: false, error: "Sipariş oluşturulamadı. Lütfen tekrar deneyin." }
    }
  }
  return { ok: false, error: "Sipariş oluşturulamadı. Lütfen tekrar deneyin." }
}

async function withDueAddonCancellationsApplied<W extends { id: string; addons: string[]; paidAddons: string[] }>(
  workshop: W,
  now: Date,
): Promise<W> {
  const applied = await applyDueAddonCancellations({ id: workshop.id }, now)
  if (applied.accounts === 0) return workshop
  const fresh = await prisma.workshop.findUnique({
    where: { id: workshop.id },
    select: { addons: true, paidAddons: true },
  })
  return fresh ? { ...workshop, addons: fresh.addons, paidAddons: fresh.paidAddons } : workshop
}

export type AddonCancelResult = { ok: true; effectiveAt: string } | { ok: false; error: string }

/**
 * Ek özelliği dönem sonunda iptal eder (#1052). Hemen kapanmaz ve iade yoktur:
 * özellik `currentPeriodEnd`'e kadar açık kalır, yenileme fiyatına girmez, vade
 * gelince faturalama action'ları / aktivasyon / cron tarafından düşürülür.
 * Uygunluk satır kilidi altında taze veriyle ve bekleyen siparişe karşı denetlenir.
 */
export async function cancelAddonAtPeriodEnd(input: { key: string }): Promise<AddonCancelResult> {
  const { user, workshop } = await requireWritableWorkshop("billing.manage")
  const parsed = addonCancelSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const { key } = parsed.data
  const account = await resolveBillingAccount(workshop)
  const now = new Date()
  if (account.isAccountWorkshop) await releaseExpiredAddonOrders({ workshopId: workshop.id }, now)

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${workshop.id} FOR UPDATE`
      const row = await tx.workshop.findUnique({
        where: { id: workshop.id },
        select: {
          subscriptionStatus: true,
          currentPeriodEnd: true,
          billingCycle: true,
          paidAddons: true,
          addons: true,
          addonCancellations: true,
        },
      })
      if (!row) return { ok: false as const, error: "Atölye bulunamadı." }
      const pendingOrders = await tx.billingOrder.count({
        where: { workshopId: workshop.id, status: "pending_payment" },
      })
      const eligibility = evaluateAddonCancelEligibility({
        isAccountWorkshop: account.isAccountWorkshop,
        subscriptionStatus: row.subscriptionStatus,
        currentPeriodEnd: row.currentPeriodEnd,
        now,
        key,
        paidAddons: row.paidAddons,
        addons: row.addons,
        hasPendingOrder: pendingOrders > 0,
        existing: row.addonCancellations,
      })
      if (!eligibility.ok) return { ok: false as const, error: eligibility.error }
      const entries = parseAddonCancellations(row.addonCancellations)
      entries.push({
        key,
        quantity: 1,
        effectiveAt: eligibility.effectiveAt,
        requestedAt: now,
        requestedByUserId: user.id,
      })
      await tx.workshop.update({
        where: { id: workshop.id },
        data: { addonCancellations: addonCancellationsColumn(entries) },
      })
      return { ok: true as const, effectiveAt: eligibility.effectiveAt, cycle: row.billingCycle ?? "monthly" }
    })
    if (!outcome.ok) return outcome

    await AuditLogAction(
      workshop.id,
      user.id,
      "Workshop",
      workshop.id,
      "billing_addon_cancel_scheduled",
      JSON.stringify({ key, effectiveAt: outcome.effectiveAt.toISOString(), cycle: outcome.cycle }),
    )
    revalidatePath("/settings/plans")
    revalidatePath("/settings/billing")
    return { ok: true, effectiveAt: outcome.effectiveAt.toISOString() }
  } catch (err) {
    console.error("[cancelAddonAtPeriodEnd] failed:", err)
    return { ok: false, error: "İptal kaydedilemedi. Lütfen tekrar deneyin." }
  }
}

/**
 * Bekleyen dönem sonu iptalini geri alır (#1052). Yalnız iptalin bağlı olduğu
 * dönem hâlâ sürüyorsa (`currentPeriodEnd === effectiveAt`) ve bekleyen sipariş
 * yokken: yenileme bu ek özellik olmadan ödenmişse geri alma o dönemi ücretsiz
 * uzatırdı.
 */
export async function resumeAddon(input: { key: string }): Promise<AddonCancelResult> {
  const { user, workshop } = await requireWritableWorkshop("billing.manage")
  const parsed = addonCancelSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message || "Geçersiz bilgiler" }
  }
  const { key } = parsed.data
  const account = await resolveBillingAccount(workshop)
  const now = new Date()
  if (account.isAccountWorkshop) await releaseExpiredAddonOrders({ workshopId: workshop.id }, now)

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${workshop.id} FOR UPDATE`
      const row = await tx.workshop.findUnique({
        where: { id: workshop.id },
        select: { currentPeriodEnd: true, billingCycle: true, addonCancellations: true },
      })
      if (!row) return { ok: false as const, error: "Atölye bulunamadı." }
      const pendingOrders = await tx.billingOrder.count({
        where: { workshopId: workshop.id, status: "pending_payment" },
      })
      const eligibility = evaluateAddonResumeEligibility({
        isAccountWorkshop: account.isAccountWorkshop,
        currentPeriodEnd: row.currentPeriodEnd,
        now,
        key,
        hasPendingOrder: pendingOrders > 0,
        existing: row.addonCancellations,
      })
      if (!eligibility.ok) return { ok: false as const, error: eligibility.error }
      const remaining = parseAddonCancellations(row.addonCancellations).filter((e) => e.key !== key)
      await tx.workshop.update({
        where: { id: workshop.id },
        data: { addonCancellations: addonCancellationsColumn(remaining) },
      })
      return { ok: true as const, effectiveAt: eligibility.entry.effectiveAt, cycle: row.billingCycle ?? "monthly" }
    })
    if (!outcome.ok) return outcome

    await AuditLogAction(
      workshop.id,
      user.id,
      "Workshop",
      workshop.id,
      "billing_addon_cancel_reverted",
      JSON.stringify({ key, effectiveAt: outcome.effectiveAt.toISOString(), cycle: outcome.cycle }),
    )
    revalidatePath("/settings/plans")
    revalidatePath("/settings/billing")
    return { ok: true, effectiveAt: outcome.effectiveAt.toISOString() }
  } catch (err) {
    console.error("[resumeAddon] failed:", err)
    return { ok: false, error: "İptal geri alınamadı. Lütfen tekrar deneyin." }
  }
}
