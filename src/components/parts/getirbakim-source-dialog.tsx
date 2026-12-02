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
import { branchFetch, isBranchClosedSessionError } from "@/lib/branches/branch-closed-fetch"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"

/**
 * Bir GetirBakım ürünü seçilince açılan "Parça nereden gelecek?" penceresi (#1149).
 * Seçenekleri `getirbakim-source.ts` belirler; burası yalnız çizer ve — liste satırı
 * stok kartı taşımıyorsa — marka + parça no ile kartı bir kez arar (kart
 * yoksa "kart yok" sayılır; arama hatası ise ayrı durumdur: seçenek kapanır).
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
  replacing = false,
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
  /** "Kalemi düzenle"de parça değiştiriliyor (#1359): dış alım seçeneği yok. */
  replacing?: boolean
  onChoose: (choice: GetirbakimSourceChoice, stockPart: StockPartLite | null) => void
  onClose: () => void
}) {
  const brand = product.brandName.trim()
  const code = (product.manufacturerPartNumber?.value || product.partNo).trim()
  const canLookup = canStock && !stockPart && brand !== "" && code.length >= 3
  // Arama sonucu hangi ürüne ait olduğunu taşır; bitmemişse "bekliyor" sayılır.
  const [lookup, setLookup] = useState<{ productId: string; part: StockPartLite | null; failed: boolean; sessionClosed: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!canLookup) return
    const controller = new AbortController()
    const qs = new URLSearchParams({ brand, code })
    branchFetch(`/api/parts/lookup?${qs}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`lookup ${res.status}`)
        return res.json()
      })
      .then((data: { result?: PartCodeLookupResult | null }) => {
        if (controller.signal.aborted) return
        const part = data.result?.source === "stock" ? data.result.part : null
        setLookup({ productId: product.id, part, failed: false, sessionClosed: false })
      })
      .catch((err: unknown) => {
        // Hata "kart yok" demek değildir: seçenek kapanır, yeniden denenebilir.
        // Oturum reddi (#1322) yeniden denemeyle düzelmez: kurtarma metni gösterilir.
        if (!controller.signal.aborted) {
          setLookup({ productId: product.id, part: null, failed: true, sessionClosed: isBranchClosedSessionError(err) })
        }
      })
    return () => controller.abort()
  }, [canLookup, brand, code, product.id, attempt])

  const lookupDone = lookup?.productId === product.id
  const foundPart = stockPart ?? (lookupDone ? lookup.part : null)
  const lookupFailed = canLookup && lookupDone && lookup.failed
  const lookupSessionClosed = lookupFailed && lookup.sessionClosed
  const options = getirbakimSourceOptions({
    product,
    stockPart: foundPart,
    stockLookupPending: canLookup && !lookupDone,
    stockLookupFailed: lookupFailed,
    canStock,
    canPurchase,
    hasOrder,
    replacing,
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
        {lookupSessionClosed && (
          <p role="alert" className="text-sm text-destructive-strong">
            {BRANCH_CLOSED_SESSION_MESSAGE}
          </p>
        )}
        {lookupFailed && !lookupSessionClosed && (
          <Button
            type="button"
            variant="link"
            size="inline"
            className="touch-manipulation"
            onClick={() => {
              setLookup(null)
              setAttempt((n) => n + 1)
            }}
          >
            Stok kartını yeniden kontrol et
          </Button>
        )}
      </div>
    </FormSurface>
  )
}
