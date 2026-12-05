import { ORDER_TOTALS_ITEM_SELECT } from "@/lib/totals"
import { getAppData } from "@/app/(app)/data"
import { AppShell } from "@/components/layout/app-shell"
import { prisma } from "@/lib/db"
import { actorCan } from "@/lib/roles"
import { Info } from "lucide-react"
import { CustomerListWithDelete } from "@/components/customers/customer-list-with-delete"
import { type CustomerRow } from "@/components/customers/customer-list"
import { ListPagination } from "@/components/shared/list-pagination"
import { summarizeCustomerOrders } from "@/lib/customer-totals"
import { istanbulMonthStart } from "@/lib/istanbul-time"
import type { Prisma } from "@prisma/client"
import { computeCollectionPage, parsePageParam } from "@/lib/cashbox/pagination"
import {
  buildCustomerListWhere,
  CUSTOMER_LIST_ORDER_BY,
  CUSTOMER_LIST_PAGE_SIZE,
  firstParam,
  parseCustomerListFilters,
  type SearchParamValue,
} from "@/lib/customers/list-query"

type SP = {
  q?: SearchParamValue
  type?: SearchParamValue
  tag?: SearchParamValue
  source?: SearchParamValue
  page?: SearchParamValue
}

export const metadata = { title: "Müşteriler" }

const customerInclude = {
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
} satisfies Prisma.CustomerInclude

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { user, workshop } = await getAppData()
  const params = await searchParams
  const filters = parseCustomerListFilters(params)
  const { q, type, tag, source } = filters
  const where = buildCustomerListWhere(user.workshopId, filters)

  const findPage = (offset: number) =>
    prisma.customer.findMany({
      where,
      include: customerInclude,
      orderBy: CUSTOMER_LIST_ORDER_BY,
      skip: offset,
      take: CUSTOMER_LIST_PAGE_SIZE,
    })

  // KPI'lar sayfanın değil süzülmüş kümenin tamamını anlatır (#1250).
  // "Tekrar Eden": iş emrine dönüşmüş birden çok kabulü olan müşteri.
  const requestedPage = parsePageParam(firstParam(params.page))
  const [firstPage, total, newThisMonth, returningGroups] = await Promise.all([
    findPage((requestedPage - 1) * CUSTOMER_LIST_PAGE_SIZE),
    prisma.customer.count({ where }),
    prisma.customer.count({ where: { AND: [where, { createdAt: { gte: istanbulMonthStart() } }] } }),
    prisma.vehicleIntakeForm.groupBy({
      by: ["customerId"],
      where: { workshopId: user.workshopId, order: { isNot: null }, customer: where },
      having: { customerId: { _count: { gt: 1 } } },
    }),
  ])
  const pageInfo = computeCollectionPage(requestedPage, total, CUSTOMER_LIST_PAGE_SIZE)
  // Filtre daraldıysa ya da son sayfadaki son kayıt silindiyse istenen sayfa
  // boş kalır; son sayfaya düş.
  const customers = pageInfo.page === requestedPage ? firstPage : await findPage(pageInfo.offset)

  const pageHref = (page: number) => {
    const sp = new URLSearchParams()
    if (q) sp.set("q", q)
    if (type) sp.set("type", type)
    if (tag) sp.set("tag", tag)
    if (source) sp.set("source", source)
    if (page > 1) sp.set("page", String(page))
    const qs = sp.toString()
    return qs ? `/customers?${qs}` : "/customers"
  }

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

  const customerKpis = {
    total,
    newThisMonth,
    returning: returningGroups.length,
  }

  return (
    <AppShell workshopName={workshop?.name} subtitle={`${total} müşteri kayıtlı`}>
      <div className="space-y-5 sm:space-y-6">
        {actorCan(user, "cashbox.manage") && (
          <div className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground flex items-start gap-2">
            <Info className="size-3.5 mt-0.5 shrink-0" />
            <span>Bakiye Özeti sayfası henüz temel düzeydedir ve ödeme/tahsilat modülü aktifleştiğinde gerçek değerlere geçecektir.</span>
          </div>
        )}

        <CustomerListWithDelete
          customers={rows}
          initialFilters={{ q, type, tag, source }}
          kpis={customerKpis}
        />
        <ListPagination
          pageInfo={pageInfo}
          total={total}
          hrefFor={pageHref}
          unit="müşteri"
        />
      </div>
    </AppShell>
  )
}
