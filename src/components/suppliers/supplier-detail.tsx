"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  DetailBlock,
  DetailEmpty,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPill,
} from "@/components/shared/detail-surface"
import { SupplierStatusBadge } from "@/components/suppliers/supplier-status-badge"
import { StockStatusBadge } from "@/components/parts/stock-status-badge"
import { formatPrice, formatStockQty } from "@/lib/parts/format"
import { formatDeliveryDays, formatPaymentTermDays } from "@/lib/suppliers/format"
import { formatDate } from "@/lib/utils-client"
import type { CriticalSupplierPart } from "@/lib/suppliers/queries"
import { Edit3, Archive, RotateCcw } from "lucide-react"

type SupplierPart = {
  id: string
  name: string
  sku: string | null
  oemNo: string | null
  stockQty: number
  criticalStockQty: number
  salePrice: number | null
  unit: string
  isActive: boolean
  category: string | null
  brand: string | null
  /** Bu tedarikçi parçanın varsayılan (alış fiyatını belirleyen) tedarikçisi mi. */
  isDefaultSupplier: boolean
  createdAt: string
  updatedAt: string
}

type SupplierType = {
  id: string
  name: string
  contactPerson: string | null
  phone: string | null
  phone2: string | null
  email: string | null
  website: string | null
  city: string | null
  district: string | null
  address: string | null
  taxNumber: string | null
  taxOffice: string | null
  categories: string[]
  paymentTermDays: number | null
  averageDeliveryDays: number | null
  performanceNote: string | null
  internalNote: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  parts: SupplierPart[]
}

export function SupplierDetail({
  supplier,
  criticalParts,
  priceByPartId = {},
}: {
  supplier: SupplierType
  criticalParts: CriticalSupplierPart[]
  priceByPartId?: Record<string, { purchasePrice: number; currency: string }>
}) {
  const router = useRouter()
  const [toggling, setToggling] = useState(false)

  async function handleToggleActive() {
    if (toggling) return
    setToggling(true)
    try {
      const { deactivateSupplierAction, reactivateSupplierAction } = await import("@/app/(app)/suppliers/actions")
      const res = supplier.isActive
        ? await deactivateSupplierAction(supplier.id)
        : await reactivateSupplierAction(supplier.id)
      if (res.error) {
        toast.error(res.error)
        return
      }
      router.refresh()
    } catch {
      toast.error("İşlem tamamlanamadı. Lütfen tekrar deneyin.")
    } finally {
      setToggling(false)
    }
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <SupplierStatusBadge isActive={supplier.isActive} size="md" />
          {supplier.categories.length > 0 && <span>Kategori: {supplier.categories.join(", ")}</span>}
          {supplier.contactPerson && <span>Yetkili: {supplier.contactPerson}</span>}
          {supplier.phone && <span>Telefon: {supplier.phone}</span>}
          {supplier.city && <span>İl: {[supplier.city, supplier.district].filter(Boolean).join(" / ")}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href={`/suppliers/${supplier.id}/edit`}>
              <Edit3 className="size-3.5" /> Düzenle
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={handleToggleActive} disabled={toggling}>
            {supplier.isActive ? <Archive className="size-3.5" /> : <RotateCcw className="size-3.5" />}
            {supplier.isActive ? "Pasifleştir" : "Aktifleştir"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <DetailPanel title="Tedarikçi Özeti">
            <DetailField label="Tedarikçi Adı">{supplier.name}</DetailField>
            <DetailField label="Yetkili Kişi">{supplier.contactPerson || "—"}</DetailField>
            <DetailField label="Kategoriler">
              {supplier.categories.length > 0 ? (
                <span className="flex flex-wrap justify-end gap-1">
                  {supplier.categories.map((c) => (
                    <Badge key={c} variant="secondary">
                      {c}
                    </Badge>
                  ))}
                </span>
              ) : (
                "—"
              )}
            </DetailField>
            {supplier.phone ? (
              <DetailField label="Telefon">
                <Button asChild variant="link" size="inline">
                  <a href={`tel:${supplier.phone}`}>{supplier.phone}</a>
                </Button>
              </DetailField>
            ) : null}
            {supplier.phone2 ? (
              <DetailField label="Telefon 2">
                <Button asChild variant="link" size="inline">
                  <a href={`tel:${supplier.phone2}`}>{supplier.phone2}</a>
                </Button>
              </DetailField>
            ) : null}
            {supplier.email ? (
              <DetailField label="E-posta">
                <Button asChild variant="link" size="inline" className="min-w-0 max-w-full shrink whitespace-normal text-right break-all">
                  <a href={`mailto:${supplier.email}`}>
                    {supplier.email}
                  </a>
                </Button>
              </DetailField>
            ) : null}
            {supplier.website ? (
              <DetailField label="Web Sitesi">
                <Button asChild variant="link" size="inline" className="min-w-0 max-w-full shrink whitespace-normal text-right break-all">
                  <a
                    href={supplier.website.startsWith("http") ? supplier.website : `https://${supplier.website}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {supplier.website}
                  </a>
                </Button>
              </DetailField>
            ) : null}
            <DetailField label="İl / İlçe">{[supplier.city, supplier.district].filter(Boolean).join(" / ") || "—"}</DetailField>
            <DetailField label="Adres" stack>
              {supplier.address || "—"}
            </DetailField>
            <DetailField label="Vergi No">{supplier.taxNumber || "—"}</DetailField>
            <DetailField label="Vergi Dairesi">{supplier.taxOffice || "—"}</DetailField>
          </DetailPanel>

          <DetailPanel title="İlişkili Parçalar" count={supplier.parts.length}>
            {supplier.parts.length === 0 ? (
              <DetailEmpty>Bu tedarikçiyle ilişkili parça yok.</DetailEmpty>
            ) : (
              supplier.parts.map((p) => {
                const purchase = priceByPartId[p.id]
                return (
                  <DetailItem
                    key={p.id}
                    title={
                      <Button asChild variant="link" size="inline" className="min-w-0 max-w-full shrink whitespace-normal text-left [overflow-wrap:anywhere]">
                        <Link href={`/parts/${p.id}`}>
                          {p.name}
                        </Link>
                      </Button>
                    }
                    sub={
                      <>
                        {p.isDefaultSupplier ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                role="img"
                                tabIndex={0}
                                className="mr-2 inline-block rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label="Varsayılan tedarikçi: parçanın alış fiyatı bu tedarikçiden alınır"
                              >
                                <Badge variant="secondary">Varsayılan</Badge>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>Parçanın alış fiyatı bu tedarikçiden alınır</TooltipContent>
                          </Tooltip>
                        ) : null}
                        {[p.sku, p.oemNo].filter(Boolean).join(" · ")}
                      </>
                    }
                    meta={
                      <>
                        <StockStatusBadge stockQty={p.stockQty} criticalStockQty={p.criticalStockQty} isActive={p.isActive} />{" "}
                        {formatStockQty(p.stockQty)} {p.unit}
                        {p.salePrice != null ? ` · Satış ${formatPrice(p.salePrice)}` : ""}
                      </>
                    }
                    end={purchase ? formatPrice(purchase.purchasePrice, purchase.currency) : undefined}
                  />
                )
              })
            )}
          </DetailPanel>

          {criticalParts.length > 0 ? (
            <DetailPanel title="Kritik Stok Parçaları" count={criticalParts.length}>
              {criticalParts.map((p) => (
                <DetailItem
                  key={p.id}
                  href={`/parts/${p.id}`}
                  title={p.name}
                  sub={p.sku}
                  meta={
                    <>
                      <DetailPill tone="destructive">{p.status === "out_of_stock" ? "Stokta Yok" : "Kritik"}</DetailPill>{" "}
                      {formatStockQty(p.stockQty)} / {formatStockQty(p.criticalStockQty)}
                    </>
                  }
                />
              ))}
            </DetailPanel>
          ) : (
            <DetailPanel title="Kritik Stok Parçaları">
              <DetailEmpty>Bu tedarikçiye bağlı kritik stokta parça yok.</DetailEmpty>
            </DetailPanel>
          )}
        </div>

        <div className="lg:col-span-1 space-y-5">
          <DetailPanel title="Operasyon Bilgileri">
            <DetailField label="Ortalama Teslimat Süresi">{formatDeliveryDays(supplier.averageDeliveryDays)}</DetailField>
            <DetailField label="Ödeme Vadesi">{formatPaymentTermDays(supplier.paymentTermDays)}</DetailField>
            {supplier.performanceNote ? (
              <DetailField label="Performans Notu" stack>
                {supplier.performanceNote}
              </DetailField>
            ) : null}
          </DetailPanel>

          {supplier.internalNote ? (
            <DetailPanel title="Dahili Notlar">
              <DetailBlock>{supplier.internalNote}</DetailBlock>
            </DetailPanel>
          ) : null}

          <DetailPanel title="Kayıt Bilgileri">
            <DetailField label="Oluşturulma">{formatDate(supplier.createdAt)}</DetailField>
            <DetailField label="Güncellenme">{formatDate(supplier.updatedAt)}</DetailField>
          </DetailPanel>
        </div>
      </div>
    </div>
  )
}
