import { getAppData } from "@/app/(app)/data"
import { requireCashboxView } from "@/lib/cashbox/view-access"
import { getFeaturePaywall } from "@/lib/feature-page-access"
import { AppShell } from "@/components/layout/app-shell"
import { prisma } from "@/lib/db"
import { notFound } from "next/navigation"
import { formatTRY } from "@/lib/format"
import { formatDateTime } from "@/lib/utils-client"
import { PaymentMethodBadge, CollectionStatusBadge, PaymentBadge } from "@/components/shared/status-badge"
import { CancelCollectionButton } from "@/components/cashbox/collection-cancel-button"
import { calculateOrderTotalsFromMinimal, ORDER_TOTALS_ITEM_SELECT } from "@/lib/totals"
import { Info, AlertTriangle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { DetailField, DetailItem, DetailPanel } from "@/components/shared/detail-surface"
import { Plate } from "@/components/shared/plate"

export const metadata = { title: "Ödeme Detayı" }

export default async function PaymentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const paywall = await getFeaturePaywall("cashbox")
  if (paywall) return paywall
  const { id } = await params
  const { user, workshop } = await getAppData()
  requireCashboxView(user)

  const collection = await prisma.collectionPayment.findFirst({
    where: { id, workshopId: user.workshopId },
    include: {
      customer: {
        select: { id: true, type: true, firstName: true, lastName: true, fullName: true, companyName: true, phone: true, email: true },
      },
      serviceOrder: {
        include: {
          items: { select: ORDER_TOTALS_ITEM_SELECT },
          intakeForm: {
            select: { vehicle: { select: { plate: true, brand: true, model: true } } },
          },
        },
      },
    },
  })

  if (!collection) notFound()

  const nameFor = () =>
    collection.customer.type === "corporate"
      ? collection.customer.companyName || "—"
      : collection.customer.fullName || `${collection.customer.firstName ?? ""} ${collection.customer.lastName ?? ""}`.trim() || "—"

  const orderTotals = collection.serviceOrder
    ? calculateOrderTotalsFromMinimal(collection.serviceOrder.items, {
        discountAmount: collection.serviceOrder.discountAmount,
        taxRate: collection.serviceOrder.taxRate,
      })
    : null

  const paidByOtherCollections = collection.serviceOrder
    ? (await prisma.collectionPayment.aggregate({
        where: {
          workshopId: user.workshopId,
          serviceOrderId: collection.serviceOrder.id,
          status: "completed",
          id: { not: collection.id },
        },
        _sum: { amount: true },
      }))._sum.amount || 0
    : 0

  const remaining = orderTotals ? Math.max(0, orderTotals.grandTotal - collection.amount - paidByOtherCollections) : 0

  return (
    <AppShell workshopName={workshop?.name} recordTitle={`Tahsilat ${formatTRY(collection.amount)}`} showGlobalSearch={false}>
      <div className="space-y-5 sm:space-y-6 max-w-3xl">
        {collection.status === "cancelled" && collection.cancellationReason && (
          <Alert variant="destructive" role="status">
            <AlertTriangle />
            <AlertTitle>İptal Bilgisi</AlertTitle>
            <AlertDescription>{collection.cancellationReason}</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <CollectionStatusBadge status={collection.status} size="md" />
          {collection.status === "completed" && (
            <CancelCollectionButton collectionId={collection.id} />
          )}
        </div>

        <div className="grid grid-cols-1 gap-7 lg:grid-cols-2 lg:gap-6">
          <div className="flex min-w-0 flex-col gap-7">
            <DetailPanel title="Tahsilat Bilgileri">
              <DetailField label="Tutar">{formatTRY(collection.amount)}</DetailField>
              <DetailField label="Tahsilat Tarihi">{formatDateTime(collection.paymentDate)}</DetailField>
              <DetailField label="Ödeme Yöntemi">
                <PaymentMethodBadge method={collection.method} />
              </DetailField>
              <DetailField label="Referans No">{collection.referenceNo || "—"}</DetailField>
              {collection.note && (
                <DetailField label="Not" stack>
                  {collection.note}
                </DetailField>
              )}
              <DetailField label="Kayıt Tarihi">{formatDateTime(collection.createdAt)}</DetailField>
            </DetailPanel>

            <DetailPanel title="Müşteri">
              <DetailItem
                href={`/customers/${collection.customer.id}`}
                title={nameFor()}
                sub={collection.customer.phone}
                meta={collection.customer.email || undefined}
              />
            </DetailPanel>
          </div>

          {collection.serviceOrder && orderTotals && (
            <DetailPanel title="Araç Kabul">
              <DetailItem
                href={`/orders/${collection.serviceOrder.id}`}
                start={<Plate plate={collection.serviceOrder.intakeForm.vehicle.plate} />}
                title={collection.serviceOrder.workOrderNo || "—"}
                sub={`${collection.serviceOrder.intakeForm.vehicle.brand} ${collection.serviceOrder.intakeForm.vehicle.model}`}
                end={<PaymentBadge status={collection.serviceOrder.paymentStatus} size="sm" />}
              />
              <DetailField label="Araç Kabul Toplamı">{formatTRY(orderTotals.grandTotal)}</DetailField>
              <DetailField label="Bu Tahsilat">
                <span className="text-primary">{formatTRY(collection.amount)}</span>
              </DetailField>
              <DetailField label="Diğer Tahsilatlar">
                <span className={paidByOtherCollections > 0 ? "text-success-strong" : undefined}>{formatTRY(paidByOtherCollections)}</span>
              </DetailField>
              <DetailField label="Toplam Tahsil Edilen">
                <span className="font-bold text-success-strong">{formatTRY(collection.amount + paidByOtherCollections)}</span>
              </DetailField>
              <DetailField label="Kalan Bakiye">
                <span className={remaining > 0 ? "font-bold text-destructive-strong" : "font-bold"}>{formatTRY(remaining)}</span>
              </DetailField>
            </DetailPanel>
          )}
        </div>

        {!collection.serviceOrder && (
          <Alert>
            <Info />
            <AlertDescription>Bu tahsilat herhangi bir araç kabulüne bağlı değil.</AlertDescription>
          </Alert>
        )}
      </div>
    </AppShell>
  )
}
