import { getAppData } from "@/app/(app)/data"
import { getFeaturePaywall } from "@/lib/feature-page-access"
import { AppShell } from "@/components/layout/app-shell"
import { SupplierDetail } from "@/components/suppliers/supplier-detail"
import { getSupplierById, getSupplierCriticalParts } from "@/lib/suppliers/queries"
import { prisma } from "@/lib/db"
import { notFound } from "next/navigation"

export const metadata = { title: "Tedarikçi Detayı" }

export default async function SupplierDetailPage(props: { params: Promise<{ id: string }> }) {
  const paywall = await getFeaturePaywall("procurement")
  if (paywall) return paywall
  const { user, workshop } = await getAppData()
  const { id } = await props.params

  const supplier = await getSupplierById(user.workshopId, id)
  if (!supplier) notFound()

  const criticalParts = await getSupplierCriticalParts(user.workshopId, id)
  const partPrices = await prisma.partSupplierPrice.findMany({
    where: { workshopId: user.workshopId, supplierId: id },
    select: { partId: true, purchasePrice: true, currency: true },
  })
  const priceByPartId = Object.fromEntries(
    partPrices.map((p) => [p.partId, { purchasePrice: p.purchasePrice, currency: p.currency }])
  )

  const serialized = {
    ...supplier,
    createdAt: supplier.createdAt.toISOString(),
    updatedAt: supplier.updatedAt.toISOString(),
    parts: supplier.parts.map((p) => ({
      ...p,
      createdAt: p.createdAt?.toISOString?.() ?? "",
      updatedAt: p.updatedAt?.toISOString?.() ?? "",
    })),
  }

  return (
    <AppShell workshopName={workshop?.name} recordTitle={supplier.name}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <SupplierDetail supplier={serialized as any} criticalParts={criticalParts} priceByPartId={priceByPartId} />
    </AppShell>
  )
}
