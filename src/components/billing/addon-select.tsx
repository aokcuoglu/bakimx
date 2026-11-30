"use client"

import { useId } from "react"
import { CheckCircle2, Circle } from "lucide-react"
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { QuantityStepper } from "@/components/shared/quantity-stepper"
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

/**
 * Paket satın alımında adetli ek şube hakkı seçimi (#1121). Ek özellik grubunun
 * altında ayrı bir satırdır (adet seçici aç/kapa öğesinin içine konmaz). Varsayılan
 * 0; fiyat paketin dönemiyle aynı dönemin şube başına tam fiyatıdır. Alınabilecek
 * hak yoksa (`max <= 0`) hiçbir şey çizmez.
 */
export function BranchSlotSelect({
  value,
  max,
  onChange,
  cycle,
  id,
  "aria-describedby": describedBy,
}: {
  value: number
  max: number
  onChange: (next: number) => void
  cycle: "monthly" | "yearly"
  /**
   * shadcn `FormControl` (Slot) kimliği ve açıklama bağı. Satır `div`'i etiketlenebilir
   * olmadığından bunlar adet çıktısına (`<output>`) iner; `aria-invalid` bilinçli olarak
   * alınmaz — hata metni zaten `aria-describedby` ile bağlı.
   */
  id?: string
  "aria-describedby"?: string
}) {
  const titleId = useId()
  if (max <= 0) return null
  const item = ADDON_CATALOG.find((a) => a.key === "multiBranch")
  const unitMinor = getAddonPriceMinor("multiBranch", cycle)
  const periodLabel = cycle === "yearly" ? "yıllık" : "aylık"

  return (
    <Item variant="outline" role="group" aria-labelledby={titleId}>
      <ItemContent className="min-w-0">
        <ItemTitle id={titleId}>Ek şube hakkı</ItemTitle>
        <ItemDescription className="text-xs text-muted-foreground-strong">
          {item?.description}
        </ItemDescription>
        <p className="text-xs text-muted-foreground-strong">En fazla {max} hak alabilirsiniz.</p>
        {value > 0 && (
          <p className="text-xs font-medium tabular-nums">
            Seçilen: {value} × {formatAddonMinor(unitMinor)} = {formatAddonMinor(unitMinor * value)} ({periodLabel})
          </p>
        )}
      </ItemContent>
      <ItemActions className="w-full justify-between gap-3 sm:w-auto">
        <span className="sm:text-right">
          <span className="block font-semibold tabular-nums">
            +{formatAddonMinor(unitMinor)} · {periodLabel}
          </span>
          <span className="block text-xs text-muted-foreground-strong">şube başına · KDV dahil</span>
        </span>
        <QuantityStepper
          value={value}
          min={0}
          max={max}
          onChange={onChange}
          label="Ek şube adedi"
          decreaseLabel="Ek şube adedini azalt"
          increaseLabel="Ek şube adedini artır"
          valueId={id}
          valueDescribedBy={describedBy}
        />
      </ItemActions>
    </Item>
  )
}
