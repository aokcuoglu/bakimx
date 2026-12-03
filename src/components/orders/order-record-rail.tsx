"use client"

import Link from "next/link"
import { DetailPanel, DetailField } from "@/components/shared/detail-surface"
import { detail } from "@/components/orders/order-detail-surface"
import { cn } from "@/lib/utils"
import { formatFuelLevel } from "@/lib/fuel-level"
import { formatDate } from "@/lib/utils-client"
import type { OrderDetailData } from "@/components/orders/order-management-panel"

/**
 * Müşteri ve araç kaydı. #911'den beri iki kolonda sağdaki yapışkan rayda,
 * tek kolonda (telefon) Özet bölümünde şikâyetin hemen altında durur. Kart
 * geniş kapsayıcıda "Araç Kabul Bilgileri" gibi iki sütuna bölünür (rayda tek
 * sütun).
 *
 * İş no, kabul tarihi, usta, geliş nedeni ve tutarlar burada YOK: iş no, tarih
 * ve geliş nedeni "Araç Kabul Bilgileri"nde, usta başlıkta, tutarlar raydaki
 * Ödeme Özeti kartında (#912). Durum ve ödeme başlıktaki haplarda.
 */
export function OrderRecordRail({
  order,
  customerName,
}: {
  order: OrderDetailData
  customerName: string
}) {
  const vehicle = `${order.vehicle.brand} ${order.vehicle.model}${order.vehicle.modelYear ? ` (${order.vehicle.modelYear})` : ""}`
  const mileage = order.intake.mileageAtIntake ?? order.vehicle.mileage

  return (
    <DetailPanel title="Müşteri & Araç">
      <div className={detail.kvWrap}>
        <div className={detail.kvCols}>
          {/* SOL: müşteri ve iletişim */}
          <div>
            <DetailField label="Müşteri">
              <Link href={`/customers/${order.customer.id}`} className={cn(detail.hit, "text-primary hover:underline")}>
                {customerName}
              </Link>
              {order.customer.type === "corporate" && order.customer.contactName ? (
                <p className="text-xs text-muted-foreground">Yetkili: {order.customer.contactName}</p>
              ) : null}
            </DetailField>
            <DetailField label="Telefon">
              <a href={`tel:${order.customer.phone}`} className={cn(detail.hit, "text-primary hover:underline")}>
                {order.customer.phone}
              </a>
            </DetailField>
            {order.customer.email ? (
              <DetailField label="E-posta">
                <a href={`mailto:${order.customer.email}`} className={cn(detail.hit, "break-all text-primary hover:underline")}>
                  {order.customer.email}
                </a>
              </DetailField>
            ) : null}
            {order.intake.approvedAt ? <DetailField label="Müşteri onayı">{formatDate(order.intake.approvedAt)}</DetailField> : null}
          </div>
          {/* SAĞ: araç ve kabuldeki durumu */}
          <div>
            <DetailField label="Araç">
              <Link href={`/vehicles/${order.vehicle.id}`} className={cn(detail.hit, "text-primary hover:underline")}>
                {vehicle}
              </Link>
            </DetailField>
            {order.vehicle.vin ? (
              <DetailField label="Şase">
                <span className="font-mono text-sm">{order.vehicle.vin}</span>
              </DetailField>
            ) : null}
            {mileage != null && (
              <DetailField label="Kilometre">{mileage.toLocaleString("tr-TR")} km</DetailField>
            )}
            {order.intake.fuelLevelAtIntake != null && (
              <DetailField label="Yakıt">{formatFuelLevel(order.intake.fuelLevelAtIntake)}</DetailField>
            )}
          </div>
        </div>
      </div>
    </DetailPanel>
  )
}
