"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { FormSurface, type FormSurfaceKind } from "@/components/shared/form-surface"
import type { PartCodeLookupResult } from "@/lib/parts/brand-code-lookup"
import {
  getirbakimSourceOptions,
  type GetirbakimSourceChoice,
} from "@/lib/parts/getirbakim-source"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import type { StockPartLite } from "@/lib/parts/suggestions"

/**
 * Bir GetirBakım ürünü seçilince açılan "Parça nereden gelecek?" penceresi (#1149).
 * Seçenekleri `getirbakim-source.ts` belirler; burası yalnız çizer ve — liste satırı
 * stok kartı taşımıyorsa — marka + parça no ile kartı bir kez arar (stok kartı
 * yoksa "kart yok" sayılır; arama hatası da öyle).
 *
 * Pencere kısa bir seçimdir (alan girişi yok): telefonda içerik boyunda alt sayfa,
 * masaüstünde diyalog.
 */
export function GetirbakimSourceDialog({
  surface,
  product,
  stockPart,
  canStock,
  canPurchase,
  hasOrder,
  onChoose,
  onClose,
}: {
  surface: FormSurfaceKind
  product: GetirbakimProduct
  /** Aramadan gelen birleşik satırın stok kartı; yoksa null (pencere kendisi arar). */
  stockPart: StockPartLite | null
  canStock: boolean
  canPurchase: boolean
  hasOrder: boolean
  onChoose: (choice: GetirbakimSourceChoice, stockPart: StockPartLite | null) => void
  onClose: () => void
}) {
  const brand = product.brandName.trim()
  const code = (product.manufacturerPartNumber?.value || product.partNo).trim()
  const canLookup = canStock && !stockPart && brand !== "" && code.length >= 3
  // Arama sonucu hangi ürüne ait olduğunu taşır; bitmemişse "bekliyor" sayılır.
  const [lookup, setLookup] = useState<{ productId: string; part: StockPartLite | null } | null>(null)

  useEffect(() => {
    if (!canLookup) return
    const controller = new AbortController()
    const qs = new URLSearchParams({ brand, code })
    fetch(`/api/parts/lookup?${qs}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: { result?: PartCodeLookupResult | null }) => {
        if (controller.signal.aborted) return
        const part = data.result?.source === "stock" ? data.result.part : null
        setLookup({ productId: product.id, part })
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup({ productId: product.id, part: null })
      })
    return () => controller.abort()
  }, [canLookup, brand, code, product.id])

  const lookupDone = lookup?.productId === product.id
  const foundPart = stockPart ?? (lookupDone ? lookup.part : null)
  const options = getirbakimSourceOptions({
    product,
    stockPart: foundPart,
    stockLookupPending: canLookup && !lookupDone,
    canStock,
    canPurchase,
    hasOrder,
  })

  return (
    <FormSurface
      surface={surface}
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title="Parça nereden gelecek?"
      description={`${product.name} · ${product.partNo}`}
      dialogClassName="sm:max-w-md"
      sheetSize="auto"
      footer={
        <Button type="button" variant="outline" size="lg" className="w-full touch-manipulation" onClick={onClose}>
          Vazgeç
        </Button>
      }
    >
      <div className="space-y-2 py-1">
        {options.map((option) => (
          <Button
            key={option.choice}
            type="button"
            variant="outline"
            size="row"
            className="w-full justify-start"
            disabled={!option.enabled}
            onClick={() => onChoose(option.choice, option.choice === "own_stock" ? foundPart : null)}
          >
            <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
              <span className="text-foreground">{option.title}</span>
              {option.note && (
                <span className="whitespace-normal text-xs font-normal text-muted-foreground-strong">{option.note}</span>
              )}
            </span>
          </Button>
        ))}
      </div>
    </FormSurface>
  )
}
