"use client"

import { Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"

/** −/+ düğmeli küçük sayı seçici (admin ek koltuk, ek şube hakkı). */
export function QuantityStepper({
  value,
  min = 0,
  max,
  disabled,
  onChange,
  label,
  decreaseLabel = "Bir azalt",
  increaseLabel = "Bir artır",
  valueLabel,
  valueId,
  valueDescribedBy,
}: {
  value: number
  min?: number
  max: number
  disabled?: boolean
  onChange: (next: number) => void
  /** Grup adı (ekran okuyucu): "Ek koltuk", "Ek şube hakkı". */
  label: string
  decreaseLabel?: string
  increaseLabel?: string
  /** Canlı bölgedeki değerin adı; verilmezse `label`. */
  valueLabel?: string
  /** Değer çıktısının kimliği — form etiketi (`FormLabel htmlFor`) buraya bağlanır. */
  valueId?: string
  /** Değer çıktısının açıklama kimlikleri (`FormDescription` / `FormMessage`). */
  valueDescribedBy?: string
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <Button type="button" size="icon" variant="outline" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label={decreaseLabel}>
        <Minus />
      </Button>
      <output
        id={valueId}
        aria-label={valueLabel ?? label}
        aria-describedby={valueDescribedBy}
        aria-live="polite"
        className="min-w-8 text-center tabular-nums"
      >
        {value}
      </output>
      <Button type="button" size="icon" variant="outline" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label={increaseLabel}>
        <Plus />
      </Button>
    </div>
  )
}
