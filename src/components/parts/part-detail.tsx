"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  DetailEmpty,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPill,
  type DetailTone,
} from "@/components/shared/detail-surface"
import { StockStatusBadge } from "@/components/parts/stock-status-badge"
import { StockMovementDialog } from "@/components/parts/stock-movement-dialog"
import { formatPrice, formatStockQty } from "@/lib/parts/format"
import { formatDate, formatDateTime } from "@/lib/utils-client"
import { Edit3, Boxes, Archive, RotateCcw } from "lucide-react"

type Movement = {
  id: string
  type: string
  quantity: number
  previousQty: number | null
  newQty: number | null
  reason: string | null
  sourceType: string | null
  createdAt: string
}

type PartType = {
  id: string
  name: string
  sku: string | null
  oemNo: string | null
  brand: string | null
  category: string | null
  description: string | null
  unit: string
  stockQty: number
  criticalStockQty: number
  purchasePrice: number | null
  salePrice: number | null
  currency: string
  supplierName: string | null
  supplierPhone: string | null
  supplierId: string | null
  supplier: { id: string; name: string; phone: string | null } | null
  shelfLocation: string | null
  barcode: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  movements: Movement[]
  supplierPrices: {
    id: string
    supplierId: string
    supplierName: string
    purchasePrice: number
    currency: string
    supplierSku: string | null
    isPreferred: boolean
  }[]
}

export function PartDetail({ part }: { part: PartType }) {
  const router = useRouter()
  const [showMovement, setShowMovement] = useState(false)
  const [toggling, setToggling] = useState(false)

  async function handleDeactivate() {
    if (toggling) return
    setToggling(true)
    try {
      const { deactivatePartAction, reactivatePartAction } = await import("@/app/(app)/parts/actions")
      const res = part.isActive ? await deactivatePartAction(part.id) : await reactivatePartAction(part.id)
      if (res.error) {
        toast.error(res.error)
        return
      }
      router.refresh()
    } catch {
      toast.error("İşlem tamamlanamadı. Lütfen tekrar deneyin.")
    } finally {
      setToggling(false)
    }
  }

  const movementLabels: Record<string, string> = {
    in: "Giriş",
    out: "Çıkış",
    adjustment: "Düzeltme",
  }

  const movementTones: Record<string, DetailTone> = {
    in: "success",
    out: "destructive",
    adjustment: "warning",
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <StockStatusBadge stockQty={part.stockQty} criticalStockQty={part.criticalStockQty} isActive={part.isActive} size="md" />
          {part.sku && <span className="font-mono text-xs">Kod: {part.sku}</span>}
          {part.oemNo && <span className="font-mono text-xs">OEM: {part.oemNo}</span>}
          {part.brand && <span>Marka: {part.brand}</span>}
          {part.category && <span>Kategori: {part.category}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setShowMovement(true)}>
            <Boxes className="size-3.5" /> Stok Hareketi
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/parts/${part.id}/edit`}>
              <Edit3 className="size-3.5" /> Düzenle
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={handleDeactivate} disabled={toggling}>
            {part.isActive ? <Archive className="size-3.5" /> : <RotateCcw className="size-3.5" />}
            {part.isActive ? "Pasifleştir" : "Aktifleştir"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          <DetailPanel title="Parça Özeti">
            <DetailField label="Stok Miktarı">
              {formatStockQty(part.stockQty)} {part.unit}
            </DetailField>
            <DetailField label="Kritik Stok">
              {formatStockQty(part.criticalStockQty)} {part.unit}
            </DetailField>
            <DetailField label="Durum">
              <StockStatusBadge stockQty={part.stockQty} criticalStockQty={part.criticalStockQty} isActive={part.isActive} />
            </DetailField>
            <DetailField label="Birim">{part.unit}</DetailField>
            <DetailField label="Raf / Lokasyon">{part.shelfLocation || "—"}</DetailField>
            <DetailField label="Barkod">{part.barcode || "—"}</DetailField>
            {part.description ? (
              <DetailField label="Açıklama" stack>
                {part.description}
              </DetailField>
            ) : null}
          </DetailPanel>

          <DetailPanel title="Stok Hareketleri" count={Math.min(part.movements.length, 20)}>
            {part.movements.length === 0 ? (
              <DetailEmpty>Henüz stok hareketi yok</DetailEmpty>
            ) : (
              part.movements.slice(0, 20).map((m) => (
                <DetailItem
                  key={m.id}
                  title={`${m.quantity} ${part.unit}`}
                  sub={
                    <>
                      <DetailPill tone={movementTones[m.type] ?? "neutral"}>{movementLabels[m.type] || m.type}</DetailPill>
                      {m.reason ? <span> {m.reason}</span> : null}
                    </>
                  }
                  meta={
                    <>
                      {formatDateTime(m.createdAt)}
                      {m.previousQty != null && m.newQty != null ? ` · ${m.previousQty} → ${m.newQty}` : null}
                    </>
                  }
                />
              ))
            )}
          </DetailPanel>
        </div>

        <div className="lg:col-span-1 space-y-5">
          <DetailPanel title="Fiyat Bilgileri">
            <DetailField label="Alış Fiyatı (varsayılan)">
              {part.purchasePrice != null ? formatPrice(part.purchasePrice, part.currency) : "—"}
            </DetailField>
            <DetailField label="Satış Fiyatı">
              {part.salePrice != null ? formatPrice(part.salePrice, part.currency) : "—"}
            </DetailField>
            <DetailField label="Para Birimi">{part.currency}</DetailField>
          </DetailPanel>

          <DetailPanel title="Tedarikçi Bilgisi">
            {part.supplierPrices.length > 0 ? (
              part.supplierPrices.map((sp) => (
                <DetailItem
                  key={sp.id}
                  href={`/suppliers/${sp.supplierId}`}
                  title={sp.supplierName}
                  sub={sp.supplierSku}
                  meta={sp.isPreferred ? "Varsayılan tedarikçi" : undefined}
                  end={formatPrice(sp.purchasePrice, sp.currency)}
                />
              ))
            ) : (
              <DetailEmpty>Tedarikçi fiyatı girilmemiş.</DetailEmpty>
            )}
            {part.supplierPrices.length > 0 ? null : part.supplier ? (
              <>
                <DetailField label="Tedarikçi">
                  <Button asChild variant="link" size="inline">
                    <Link href={`/suppliers/${part.supplier.id}`}>{part.supplier.name}</Link>
                  </Button>
                </DetailField>
                {part.supplier.phone ? (
                  <DetailField label="Telefon">
                    <Button asChild variant="link" size="inline">
                      <a href={`tel:${part.supplier.phone}`}>{part.supplier.phone}</a>
                    </Button>
                  </DetailField>
                ) : null}
              </>
            ) : (
              <>
                <DetailField label="Tedarikçi Adı">{part.supplierName || "—"}</DetailField>
                {part.supplierPhone ? (
                  <DetailField label="Telefon">
                    <Button asChild variant="link" size="inline">
                      <a href={`tel:${part.supplierPhone}`}>{part.supplierPhone}</a>
                    </Button>
                  </DetailField>
                ) : null}
              </>
            )}
          </DetailPanel>

          <DetailPanel title="Kayıt Bilgileri">
            <DetailField label="Oluşturulma">{formatDate(part.createdAt)}</DetailField>
            <DetailField label="Güncellenme">{formatDate(part.updatedAt)}</DetailField>
          </DetailPanel>
        </div>
      </div>

      {showMovement && (
        <StockMovementDialog
          partId={part.id}
          partName={part.name}
          currentStock={part.stockQty}
          unit={part.unit}
          onClose={() => {
            setShowMovement(false)
            router.refresh()
          }}
        />
      )}
    </div>
  )
}
