"use client"

import type { ReactNode } from "react"
import { CheckCircle2, CircleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DetailPanel, DetailPill } from "@/components/shared/detail-surface"
import { detail } from "@/components/orders/order-detail-surface"
import {
  checklistSummary,
  type OrderChecklistAction,
  type OrderChecklistItem,
} from "@/lib/orders/order-checklist"
import { cn } from "@/lib/utils"

/**
 * İş emri "Eksikler" bölümü (#1146): hızlı işlemlerin altında, emirde ne kaldığını
 * tek bakışta gösterir. Eksik satırlar önce ve düzeltileceği yere götüren eylemle;
 * tamamlananlar ✓ ile, soluk.
 *
 * Usta satırının eylemi bir düğme değil, başlıktakiyle aynı atama bileşenidir
 * (`assignSlot`): atama penceresi sayfanın başına kaydırmadan burada açılır.
 */
export function OrderChecklist({
  items,
  onAction,
  assignSlot,
}: {
  items: readonly OrderChecklistItem[]
  onAction: (action: OrderChecklistAction, opener: HTMLElement) => void
  /** "Usta ata" eylemi; verilmezse usta satırı eylemsiz kalır. */
  assignSlot?: ReactNode
}) {
  const { missing } = checklistSummary(items)
  // Eksikler önce; her iki grup kendi içinde sabit sırasını korur.
  const ordered = [...items.filter((item) => !item.done), ...items.filter((item) => item.done)]

  return (
    <DetailPanel
      title="Eksikler"
      aside={
        <DetailPill tone={missing > 0 ? "warning" : "success"}>
          {missing === 0 && <CheckCircle2 className="size-3.5" />}
          {missing > 0 ? `${missing} eksik` : "Eksik yok"}
        </DetailPill>
      }
    >
      <ul>
        {ordered.map((item) => (
          <li key={item.key} className={cn(detail.block, "flex items-center gap-3")}>
            {item.done ? (
              <CheckCircle2 aria-hidden className="size-5 shrink-0 text-success-strong" />
            ) : (
              <CircleAlert aria-hidden className="size-5 shrink-0 text-warning-strong" />
            )}
            <div className="min-w-0 flex-1">
              <p
                className={cn(
                  "text-[15px] leading-5",
                  item.done ? "text-muted-foreground" : "font-medium text-foreground",
                )}
              >
                <span className="sr-only">{item.done ? "Tamam: " : "Eksik: "}</span>
                {item.label}
              </p>
              {item.detail && !item.done && (
                <p className="truncate text-[13px] leading-[18px] text-muted-foreground">{item.detail}</p>
              )}
            </div>
            {!item.done &&
              (item.action === "assign" ? (
                assignSlot ?? null
              ) : (
                <Button
                  variant="link"
                  size="inline"
                  className={cn(detail.hit, "shrink-0")}
                  onClick={(event) => onAction(item.action, event.currentTarget)}
                >
                  {item.actionLabel}
                </Button>
              ))}
          </li>
        ))}
      </ul>
    </DetailPanel>
  )
}
