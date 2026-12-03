"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { QuoteStatusBadge } from "@/components/quotes/quote-status-badge"
import { Plate } from "@/components/shared/plate"
import { Button } from "@/components/ui/button"
import {
  DetailBlock,
  DetailEmpty,
  DetailField,
  DetailItem,
  DetailPanel,
  DetailPanelLink,
  DetailPill,
} from "@/components/shared/detail-surface"
import { formatTRY, customerDisplayName } from "@/lib/format"
import { bpsToPercent } from "@/lib/money"
import { calculateOrderTotals } from "@/lib/totals"
import { formatDate } from "@/lib/utils-client"
import { updateQuoteStatusAction, convertQuoteToWorkOrderAction } from "@/app/(app)/quotes/actions"
import { Printer, Share2, Loader2, ArrowRight, Info, Calendar } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { QUOTE_STATUS } from "@/lib/constants"
import { getWhatsAppShareUrl } from "@/lib/share/whatsapp"

type QuoteItem = {
  id: string
  type: string
  name: string
  quantity: number
  unitPrice: number | null
  totalPrice: number | null
  note: string | null
}

type QuoteDetailData = {
  id: string
  quoteNo: string
  status: string
  title: string | null
  customerRequest: string | null
  internalNote: string | null
  validUntil: string | null
  estimatedPartsTotal: number | null
  estimatedLaborTotal: number | null
  discountAmount: number | null
  taxRate: number | null
  grandTotal: number | null
  createdAt: string
  customer: {
    id: string
    firstName: string | null
    lastName: string | null
    fullName: string | null
    companyName: string | null
    type: string
    phone: string
    email: string | null
  }
  vehicle: {
    id: string
    plate: string
    brand: string
    model: string
  } | null
  items: QuoteItem[]
  convertedServiceOrder: { id: string; workOrderNo: string | null } | null
}

export function QuoteDetail({ quote }: { quote: QuoteDetailData }) {
  const router = useRouter()
  const [statusLoading, setStatusLoading] = useState(false)
  const [convertLoading, setConvertLoading] = useState(false)
  const [error, setError] = useState("")

  // All amounts kuruş; quote.taxRate is bps. money.ts is the single authority.
  const totals = calculateOrderTotals(quote.items, {
    discountAmount: quote.discountAmount,
    taxRate: quote.taxRate,
  })
  const partsTotal = totals.partsTotal
  const laborTotal = totals.laborTotal
  const subtotal = totals.subtotal
  const discount = totals.discountAmount
  const effectiveTaxRate = quote.taxRate ?? 0 // bps
  const taxAmount = totals.taxAmount
  const grandTotal = quote.grandTotal ?? totals.grandTotal

  const validStatusTransitions: Record<string, string[]> = {
    draft: ["sent", "cancelled"],
    sent: ["accepted", "rejected", "expired"],
    accepted: ["converted"],
    rejected: [],
    expired: [],
    converted: [],
    cancelled: [],
  }

  const nextStatuses = validStatusTransitions[quote.status] || []
  const isConvertedOrCancelled = quote.status === "converted" || quote.status === "cancelled"

  async function handleStatusChange(newStatus: string) {
    setStatusLoading(true)
    setError("")
    const formData = new FormData()
    formData.set("quoteId", quote.id)
    formData.set("status", newStatus)
    try {
      const result = await updateQuoteStatusAction(formData)
      if (result.error) {
        setError(result.error)
      } else {
        router.refresh()
      }
    } catch {
      setError("Durum güncellenemedi")
    } finally {
      setStatusLoading(false)
    }
  }

  async function handleConvert() {
    setConvertLoading(true)
    setError("")
    const formData = new FormData()
    formData.set("quoteId", quote.id)
    try {
      const result = await convertQuoteToWorkOrderAction(formData)
      if (result.error) {
        setError(result.error)
      } else if (result.success && result.orderId) {
        router.push(`/orders/${result.orderId}`)
      }
    } catch {
      setError("Dönüştürme başarısız")
    } finally {
      setConvertLoading(false)
    }
  }

  function handleWhatsApp() {
    const customerName = customerDisplayName(quote.customer)
    let text = `Merhaba ${customerName},\n${quote.quoteNo} numaralı teklifiniz hazır.\n`
    if (grandTotal > 0) {
      text += `Toplam Tutar: ${formatTRY(grandTotal)}\n`
    }
    if (quote.validUntil) {
      text += `Geçerlilik Tarihi: ${formatDate(quote.validUntil)}\n`
    }
    text += "\nDetaylı bilgi için bize ulaşabilirsiniz."
    window.open(getWhatsAppShareUrl(text), "_blank")
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {error && (
        <Alert variant="destructive">
          <Info />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <header className="rounded-lg bg-card p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <QuoteStatusBadge status={quote.status} size="md" />
              </div>
              {quote.title && (
                <p className="text-sm text-muted-foreground mt-1">{quote.title}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xl font-bold text-foreground">
              {grandTotal > 0 ? formatTRY(grandTotal) : "—"}
            </span>
            {quote.validUntil && (
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Calendar className="size-3" />
                {formatDate(quote.validUntil)}
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-7 lg:grid-cols-3 lg:gap-x-6">
        <div className="flex min-w-0 flex-col gap-7 lg:col-span-2">
          <DetailPanel
            title="Müşteri"
            aside={<DetailPanelLink href={`/customers/${quote.customer.id}`}>Müşteri Detayı</DetailPanelLink>}
          >
            <DetailField label="Ad">{customerDisplayName(quote.customer)}</DetailField>
            <DetailField label="Telefon">
              <Button asChild variant="link" size="inline">
                <a href={`tel:${quote.customer.phone}`}>{quote.customer.phone}</a>
              </Button>
            </DetailField>
          </DetailPanel>

          {quote.vehicle && (
            <DetailPanel title="Araç">
              <DetailItem
                href={`/vehicles/${quote.vehicle.id}`}
                start={<Plate plate={quote.vehicle.plate} size="sm" />}
                title={`${quote.vehicle.brand} ${quote.vehicle.model}`}
              />
            </DetailPanel>
          )}

          {quote.customerRequest && (
            <DetailPanel title="Müşteri Talebi">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{quote.customerRequest}</p>
              </DetailBlock>
            </DetailPanel>
          )}

          <DetailPanel title="Teklif Kalemleri" count={quote.items.length}>
            {quote.items.length === 0 ? (
              <DetailEmpty>Henüz kalem eklenmemiş</DetailEmpty>
            ) : (
              <div className="overflow-x-auto px-4 py-3 sm:px-5">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="text-xs text-muted-foreground border-b border-border">
                    <tr>
                      <th className="text-left pb-2 font-semibold pr-3">Tip</th>
                      <th className="text-left pb-2 font-semibold pr-3">Ad</th>
                      <th className="text-right pb-2 font-semibold pr-3">Miktar</th>
                      <th className="text-right pb-2 font-semibold pr-3">Birim Fiyat</th>
                      <th className="text-right pb-2 font-semibold pr-3">Tutar</th>
                      <th className="text-left pb-2 font-semibold">Not</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {quote.items.map((item) => (
                      <tr key={item.id} className="text-foreground">
                        <td className="py-2 pr-3">
                          <DetailPill tone={item.type === "part" ? "neutral" : "info"}>
                            {item.type === "part" ? "Parça" : item.type === "external_labor" ? "Dış İşçilik" : "İşçilik"}
                          </DetailPill>
                        </td>
                        <td className="py-2 pr-3 font-medium">{item.name}</td>
                        <td className="py-2 pr-3 text-right text-muted-foreground">{item.quantity}</td>
                        <td className="py-2 pr-3 text-right text-muted-foreground">
                          {item.unitPrice != null ? formatTRY(item.unitPrice) : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right font-medium">
                          {item.totalPrice != null ? formatTRY(item.totalPrice) : "—"}
                        </td>
                        <td className="py-2 text-xs text-muted-foreground">{item.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </DetailPanel>

          {quote.internalNote && (
            <DetailPanel title="İç Not">
              <DetailBlock>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{quote.internalNote}</p>
                <p className="mt-1 text-xs text-muted-foreground italic">Bu not müşteri çıktısında gösterilmez</p>
              </DetailBlock>
            </DetailPanel>
          )}

          {quote.convertedServiceOrder && (
            <DetailPanel title="Araç Kabulü">
              <DetailItem
                href={`/orders/${quote.convertedServiceOrder.id}`}
                title={quote.convertedServiceOrder.workOrderNo || "Araç Kabul"}
                sub="Bu teklif araç kabulüne çevrildi"
              />
            </DetailPanel>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-7">
          <DetailPanel title="Fiyatlandırma">
            <DetailField label="Parça Toplamı">{partsTotal > 0 ? formatTRY(partsTotal) : "—"}</DetailField>
            <DetailField label="İşçilik Toplamı">{laborTotal > 0 ? formatTRY(laborTotal) : "—"}</DetailField>
            <DetailField label="Ara Toplam">{subtotal > 0 ? formatTRY(subtotal) : "—"}</DetailField>
            <DetailField label="İndirim">{discount > 0 ? `-${formatTRY(discount)}` : "—"}</DetailField>
            <DetailField label={`KDV (%${bpsToPercent(effectiveTaxRate)})`}>
              {taxAmount > 0 ? formatTRY(taxAmount) : "—"}
            </DetailField>
            <DetailField label="Genel Toplam">
              <span className="text-lg font-bold">{grandTotal > 0 ? formatTRY(grandTotal) : "—"}</span>
            </DetailField>
          </DetailPanel>

          {nextStatuses.length > 0 && (
            <DetailPanel title="Durum Güncelle" bare>
              <div className="space-y-2">
                {nextStatuses.map((s) => {
                  const info = QUOTE_STATUS[s as keyof typeof QUOTE_STATUS]
                  return (
                    <Button
                      key={s}
                      type="button"
                      variant={s === "cancelled" ? "destructive-outline" : "foreground"}
                      className="w-full gap-2"
                      disabled={statusLoading}
                      onClick={() => handleStatusChange(s)}
                    >
                      {statusLoading ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      {info?.label || s}
                    </Button>
                  )
                })}
              </div>
            </DetailPanel>
          )}

          {!isConvertedOrCancelled && (
            <DetailPanel title="İşlemler" bare>
            <Button
              type="button"
              variant="outline"
              className="w-full gap-2"
              disabled={convertLoading}
              onClick={handleConvert}
            >
              {convertLoading ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
              Araç Kabulüne Çevir
            </Button>
          </DetailPanel>
          )}

          <DetailPanel title="Paylaş" bare>
            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                disabled
                className="w-full justify-start text-muted-foreground"
              >
                <Printer className="size-4" />
                Yazdır / PDF
              </Button>
              <Button
                variant="whatsapp"
                type="button"
                className="w-full justify-start"
                onClick={handleWhatsApp}
              >
                <Share2 className="size-4" />
                WhatsApp ile Paylaş
              </Button>
            </div>
          </DetailPanel>
        </aside>
      </div>
    </div>
  )
}
