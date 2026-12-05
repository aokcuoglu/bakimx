import { prisma } from "@/lib/db"
import type { Prisma } from "@prisma/client"
import { pickAccountWorkshopId } from "@/lib/billing/account-pick"
import { resolveBillingAccountWith, type BillingAccount } from "@/lib/billing/account-resolve"

export { pickAccountWorkshopId }
export type { BillingAccount }

/** Faturalama hesabı: kuruluşsuz atölye kendi hesabıdır; kuruluşta en eski müşteri atölyesi. */
export async function resolveBillingAccount(
  w: { id: string; organizationId: string | null },
  db: Prisma.TransactionClient = prisma,
): Promise<BillingAccount> {
  return resolveBillingAccountWith(db, w)
}
