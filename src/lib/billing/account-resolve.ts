// Yalnız göreli içe aktarım: scripts/ de (CLI) bu çözümlemeyi kullanabilsin diye
// takma ad ve sunucu-işareti yok. `resolveBillingAccount` (account.ts) ince bir sarmalayıcıdır.
import type { Prisma } from "@prisma/client"
import { pickAccountWorkshopId } from "./account-pick"

export type BillingAccount = {
  accountWorkshopId: string
  organizationId: string | null
  workshopIds: string[]
  /** #1176: kapatılmamış (`closedAt` boş) müşteri atölyeleri — kullanılan şube hakkı bunlardan sayılır. */
  openWorkshopIds: string[]
  isAccountWorkshop: boolean
}

/** Faturalama hesabı: kuruluşsuz atölye kendi hesabıdır; kuruluşta en eski müşteri atölyesi. */
export async function resolveBillingAccountWith(
  db: Prisma.TransactionClient,
  w: { id: string; organizationId: string | null },
): Promise<BillingAccount> {
  if (!w.organizationId) {
    return {
      accountWorkshopId: w.id,
      organizationId: null,
      workshopIds: [w.id],
      openWorkshopIds: [w.id],
      isAccountWorkshop: true,
    }
  }
  const rows = await db.workshop.findMany({
    where: { organizationId: w.organizationId, kind: "customer" },
    select: { id: true, createdAt: true, closedAt: true },
  })
  if (rows.length === 0) {
    return {
      accountWorkshopId: w.id,
      organizationId: w.organizationId,
      workshopIds: [w.id],
      openWorkshopIds: [w.id],
      isAccountWorkshop: true,
    }
  }
  const accountWorkshopId = pickAccountWorkshopId(rows)
  return {
    accountWorkshopId,
    organizationId: w.organizationId,
    workshopIds: rows.map((r) => r.id),
    // Gevşek `== null`: alanı taşımayan test fikstürleri açık sayılır.
    openWorkshopIds: rows.filter((r) => r.closedAt == null).map((r) => r.id),
    isAccountWorkshop: accountWorkshopId === w.id,
  }
}
