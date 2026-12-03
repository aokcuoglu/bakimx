import surface from "@/components/dashboard/surface.module.css"
import { ORDER_STATUS, PAYMENT_STATUS } from "@/lib/constants"
import { paymentPillTone } from "@/lib/orders/payment-pill"
import { orderStatusPillTone } from "@/lib/orders/status-pill"
import { cn } from "@/lib/utils"
import detail from "./order-detail.module.css"

// Birim testlerinden erişilebilen modüller (header-actions.test.ts →
// order-management-panel → burası) `surface.tsx`i içeri almamalı: KPI fontu için
// `next/font/google` yükler ve bun'da çöker. work-order-detail.tsx surface.tsx'i
// kendisi içeri alır; burada yalnız CSS modülü kullanılır.
export { detail, surface }

/**
 * Panel, etiket/değer satırı, liste satırı ve hap paylaşılan yüzeyden gelir
 * (`@/components/shared/detail-surface`, #1366). Bu yeniden dışa aktarım iş emri
 * dosyalarının içe aktarımlarını değiştirmemek için duruyor; temizliği #1397.
 */
export {
  DetailPanel,
  DetailField,
  DetailField as DetailRow,
  DetailEmpty,
  DetailItem,
  DetailPill,
  type DetailTone,
} from "@/components/shared/detail-surface"

export function OrderPaymentPill({ status }: { status: string }) {
  return (
    <span className={cn(surface.pill, surface[`tone-${paymentPillTone(status)}`])}>
      {PAYMENT_STATUS[status as keyof typeof PAYMENT_STATUS]?.label ?? status}
    </span>
  )
}

/** `DashOrderStatus`un eşi: birim testinden erişilen modüller dashboard/surface.tsx'i almaz (bkz. üst not). */
export function OrderStatusPill({ status }: { status: string }) {
  return (
    <span className={cn(surface.pill, surface[`tone-${orderStatusPillTone(status)}`])}>
      {ORDER_STATUS[status as keyof typeof ORDER_STATUS]?.label ?? status}
    </span>
  )
}
