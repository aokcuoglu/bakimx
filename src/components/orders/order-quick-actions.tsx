"use client"

import { Camera, PackagePlus, Wallet, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { OrderQuickAction } from "@/lib/orders/quick-actions"

const QUICK_ACTIONS: Record<OrderQuickAction, { label: string; short: string; Icon: typeof Camera }> = {
  parca: { label: "Parça ekle", short: "Parça", Icon: PackagePlus },
  iscilik: { label: "İşçilik ekle", short: "İşçilik", Icon: Wrench },
  foto: { label: "Fotoğraf ekle", short: "Fotoğraf", Icon: Camera },
  tahsilat: { label: "Tahsilat al", short: "Tahsilat", Icon: Wallet },
}

/**
 * Hızlı butonlar (#881). Hangi butonların görüneceği `orderQuickActions`tadır;
 * burası yalnız çizer.
 * - `row`: iki kolonlu düzende başlığın altında tek sıra.
 * - `dock` (#1143): tek kolonda yapışkan işlem şeridinin üst satırı — dört
 *   düğme yan yana, ikon üstte kısa etiket altta. Erişilebilir ad tam etiket
 *   ("Parça ekle"); görünen kısa etiket adın başında (WCAG 2.5.3).
 */
export function OrderQuickActions({
  actions,
  onAction,
  layout = "row",
}: {
  actions: readonly OrderQuickAction[]
  /** Düğmeyi de alır: açılan pencere kapanınca odak oraya döner (#913). */
  onAction: (action: OrderQuickAction, opener: HTMLElement) => void
  layout?: "row" | "dock"
}) {
  if (actions.length === 0) return null
  if (layout === "dock") {
    return (
      <div role="group" aria-label="Hızlı işlemler" className="flex gap-1">
        {actions.map((action) => {
          const { label, short, Icon } = QUICK_ACTIONS[action]
          return (
            <Button
              key={action}
              type="button"
              variant="ghost"
              size="dock"
              aria-label={label}
              className="min-w-0 flex-1"
              onClick={(event) => onAction(action, event.currentTarget)}
            >
              <Icon aria-hidden className="text-primary" />
              {short}
            </Button>
          )
        })}
      </div>
    )
  }
  return (
    <div role="group" aria-label="Hızlı işlemler" className="flex flex-wrap gap-2">
      {actions.map((action) => {
        const { label, Icon } = QUICK_ACTIONS[action]
        return (
          <Button key={action} type="button" variant="outline" onClick={(event) => onAction(action, event.currentTarget)}>
            <Icon aria-hidden className="text-primary" />
            {label}
          </Button>
        )
      })}
    </div>
  )
}
