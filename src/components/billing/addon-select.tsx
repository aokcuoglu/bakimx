"use client"

import { CheckCircle2, Circle } from "lucide-react"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  formatAddonMinor,
  getAddonPriceMinor,
  isAddonOrderKey,
  type AddonOrderKey,
} from "@/lib/billing/addon-pricing"
import { ADDON_CATALOG } from "@/lib/plans-catalog"

/** Paket satın alımındaki ek özellik seçiminin başlığı ve açıklaması (#1053) — sihirbaz ve pencere ortak. */
export const ADDON_SELECT_HEADING = "Ek özellik seçin (isteğe bağlı)"
export const ADDON_SELECT_DESCRIPTION =
  "Seçtiğiniz ek özellikler paketle aynı dönemde başlar ve birlikte yenilenir. Sonradan Ayarlar → Paketler’den de ekleyebilirsiniz."

/**
 * Paket satın alımında isteğe bağlı ek özellik seçimi (#1053). Hiçbiri önceden
 * seçili gelmez; fiyat paketin dönemiyle (aylık/yıllık) aynı dönemin tam fiyatıdır.
 * Seçilecek bir şey yoksa hiçbir şey çizmez.
 */
export function AddonSelect({
  keys,
  value,
  onChange,
  cycle,
  trialOpenKeys = [],
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  ...a11y
}: {
  keys: readonly AddonOrderKey[]
  value: readonly AddonOrderKey[]
  onChange: (next: AddonOrderKey[]) => void
  cycle: "monthly" | "yearly"
  /** Denemede şu an açık olanlar: paket alınıp eklenmezse kapanır. */
  trialOpenKeys?: readonly AddonOrderKey[]
  /** Görünür başlığa bağlanır; verilmezse varsayılan `aria-label` kullanılır. */
  "aria-labelledby"?: string
  "aria-label"?: string
  /** shadcn `FormControl` (Slot) bağladığı kimlik/aria nitelikleri gruba iner. */
  id?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
}) {
  if (keys.length === 0) return null
  const selected = new Set(value)
  const periodSuffix = cycle === "yearly" ? "/yıl" : "/ay"

  return (
    <ToggleGroup
      type="multiple"
      variant="outline"
      size="row"
      value={[...value]}
      onValueChange={(next) => onChange(next.filter(isAddonOrderKey))}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabelledBy ? undefined : (ariaLabel ?? "Ek özellikler (isteğe bağlı)")}
      className="grid w-full grid-cols-1 items-stretch gap-2"
      {...a11y}
    >
      {keys.map((key) => {
        const item = ADDON_CATALOG.find((a) => a.key === key)
        if (!item) return null
        const isOn = selected.has(key)
        return (
          <ToggleGroupItem key={key} value={key} className="w-full items-start">
            {isOn ? (
              <CheckCircle2 className="mt-0.5 text-primary" aria-hidden="true" />
            ) : (
              <Circle className="mt-0.5 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{item.name}</span>
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground-strong">
                {item.description}
              </span>
              {item.includedUsage && (
                <span className="mt-0.5 block text-xs font-normal text-muted-foreground-strong">
                  {item.includedUsage}
                </span>
              )}
              {trialOpenKeys.includes(key) && (
                <span className="mt-1 block text-xs font-medium text-warning-strong">
                  Denemede açık — paketle birlikte kapanır
                </span>
              )}
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-semibold tabular-nums">
                +{formatAddonMinor(getAddonPriceMinor(key, cycle))}
              </span>
              <span className="block text-xs font-normal text-muted-foreground-strong">
                {periodSuffix} · KDV dahil
              </span>
            </span>
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
