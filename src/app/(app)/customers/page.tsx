import { ORDER_TOTALS_ITEM_SELECT } from "@/lib/totals"
import { getAppData } from "@/app/(app)/data"
import { AppShell } from "@/components/layout/app-shell"
import { prisma } from "@/lib/db"
import { Info } from "lucide-react"
import { CustomerListWithDelete } from "@/components/customers/customer-list-with-delete"
import { type CustomerRow } from "@/components/customers/customer-list"
import { summarizeCustomerOrders } from "@/lib/customer-totals"
import { istanbulMonthStart } from "@/lib/istanbul-time"
import type { Prisma } from "@prisma/client"
import { findCustomerIdsByNameKey } from "@/lib/customers/name-search"

type SP = { q?: string; type?: string; tag?: string; source?: string }

export const metadata = { title: "Müşteriler" }

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { user, workshop } = await getAppData()
  const params = await searchParams
  const q = (params.q || "").trim()
  const type = (params.type === "individual" || params.type === "corporate") ? params.type : ""
  const tag = (params.tag || "").trim()
  const source = (params.source || "").trim()

  const where: Prisma.CustomerWhereInput = { workshopId: user.workshopId }
  if (q) {
    // Boşluk / Türkçe harf duyarsız ad eşleşmesi: "abcoto" → "ABC OTO" (#1238).
    const nameKeyIds = await findCustomerIdsByNameKey(prisma, user.workshopId, q, 500)
    where.OR = [
      ...(nameKeyIds.length ? [{ id: { in: nameKeyIds } }] : []),
      { firstName: { contains: q, mode: "insensitive" } },
      { lastName: { contains: q, mode: "insensitive" } },
      { fullName: { contains: q, mode: "insensitive" } },
      { companyName: { contains: q, mode: "insensitive" } },
      { contactName: { contains: q, mode: "insensitive" } },
      { phone: { contains: q } },
      { phone2: { contains: q } },
      { email: { contains: q, mode: "insensitive" } },
      { vehicles: { some: { plate: { contains: q, mode: "insensitive" } } } },
    ]
  }
  if (type) where.type = type as Prisma.EnumCustomerTypeFilter
  if (tag) where.tag = tag as Prisma.EnumCustomerTagNullableFilter
  if (source) where.source = source as Prisma.EnumCustomerSourceNullableFilter

  const customers = await prisma.customer.findMany({
    where,
    include: {
      _count: { select: { vehicles: true } },
      vehicles: { select: { id: true, plate: true } },
      intakes: {
        orderBy: { createdAt: "desc" },
        take: 50,
        include: {
          order: {
            select: {
              id: true,
              status: true,
              paymentStatus: true,
              items: { select: ORDER_TOTALS_ITEM_SELECT },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  })

  const rows: CustomerRow[] = customers.map((c) => {
    const orders = c.intakes
      .map((i) => i.order)
      .filter((o): o is NonNullable<typeof o> => o != null)
    const balance = summarizeCustomerOrders(orders, c.createdAt)
    return {
      id: c.id,
      type: c.type || "individual",
      firstName: c.firstName,
      lastName: c.lastName,
      fullName: c.fullName,
      companyName: c.companyName,
      phone: c.phone,
      email: c.email,
      tag: c.tag || null,
      source: c.source || null,
      createdAt: c.createdAt.toISOString(),
      vehiclesCount: c._count.vehicles,
      workOrdersCount: orders.length,
      grandTotal: balance.grandTotal,
      vehiclesPlates: c.vehicles.map((v) => v.plate),
    }
  })

  const monthStart = istanbulMonthStart()
  const newThisMonth = customers.filter((c) => c.createdAt >= monthStart).length
  const returning = customers.filter((c) => {
    const orders = c.intakes
      .map((i) => i.order)
      .filter((o): o is NonNullable<typeof o> => o != null)
    return orders.length > 1
  }).length

  const customerKpis = {
    total: customers.length,
    newThisMonth,
    returning,
  }

  return (
    <AppShell workshopName={workshop?.name} subtitle={`${rows.length} müşteri kayıtlı`}>
      <div className="space-y-5 sm:space-y-6">
        <div className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground flex items-start gap-2">
          <Info className="size-3.5 mt-0.5 shrink-0" />
          <span>Bakiye Özeti sayfası henüz temel düzeydedir ve ödeme/tahsilat modülü aktifleştiğinde gerçek değerlere geçecektir.</span>
        </div>

        <CustomerListWithDelete
          customers={rows}
          initialFilters={{ q, type: type as "" | "individual" | "corporate", tag, source }}
          kpis={customerKpis}
        />
      </div>
    </AppShell>
  )
}
