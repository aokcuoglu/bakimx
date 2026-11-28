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
  decreaseLabel,
  increaseLabel,
}: {
  value: number
  min?: number
  max: number
  disabled?: boolean
  onChange: (next: number) => void
  decreaseLabel: string
  increaseLabel: string
}) {
  return (
    <div className="flex items-center gap-2">
      <Button size="icon" variant="outline" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} aria-label={decreaseLabel}>
        <Minus />
      </Button>
      <span className="w-6 text-center tabular-nums">{value}</span>
      <Button size="icon" variant="outline" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} aria-label={increaseLabel}>
        <Plus />
      </Button>
    </div>
  )
}
