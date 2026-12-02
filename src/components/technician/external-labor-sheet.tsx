"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Pencil, Plus, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/ui/date-picker"
import { FormSurface, type FormSurfaceKind } from "@/components/shared/form-surface"
import { parseTRYToKurus } from "@/lib/money"
import { formatTrDate } from "@/lib/format-date"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

/**
 * "Dış İşçilik Ekle" — teknisyenin araca dışarıda yaptırdığı işçiliği (rot
 * balansı, kaportacı vb.) DOĞRUDAN iş emri kalemi olarak ekler.
 *
 * "Talepler" akışının yerine geçti: talep açıp ofisin kaleme çevirmesi yok,
 * kalem anında oluşur ve tutarı iş emri toplamına işlenir. Sunucu kapısı,
 * işçilik composer'ıyla AYNI `/api/orders/items` POST'u — tip
 * `external_labor`, miktar 1, kaynak `manual`, satır KDV'si kapalı (grid'in
 * boş taslağıyla aynı varsayımlar).
 *
 * Girilen tutar dışarıya ÖDENEN paradır → `purchasePriceKurus` (#749). Satış
 * fiyatı sunucuda ondan ön-dolar; üstüne kârı ofis koyar. Usta satış fiyatını
 * belirlemez (dış alımdaki parça formuyla aynı sözleşme). Firma ("nerede yaptırıldı") opsiyoneldir
 * ve `supplierName` kolonuna yazılır; parça/işçilik satırlarında bu alan boş
 * kalır (bkz. addOrderItemAction).
 */
export function AddExternalLaborButton({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus />
        Dış İşçilik
      </Button>
      {open && <ExternalLaborSheet orderId={orderId} item={null} open onOpenChange={setOpen} />}
    </>
  )
}

export type ExternalLaborFormItem = {
  id: string
  name: string
  supplierName: string | null
  /** Dışarıya ödenen tutar (kuruş, KDV hariç). #749 öncesi kayıtlarda boş. */
  purchasePriceKurus: number | null
  note: string | null
  purchasedAt: string | null
  createdAt: string
}

function isoToTr(iso: string | null): string {
  if (!iso) return ""
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return formatTrDate(date)
}

/** Kart üzerindeki kalem simgesi — dış işçilik kaydını düzenler. */
export function EditExternalLaborButton({ orderId, item }: { orderId: string; item: ExternalLaborFormItem }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => setOpen(true)}
        aria-label={`${item.name} — dış işçilik kaydını düzenle`}
        className="text-muted-foreground hover:text-foreground"
      >
        <Pencil className="size-4" />
      </Button>
      {open && <ExternalLaborSheet orderId={orderId} item={item} open onOpenChange={setOpen} />}
    </>
  )
}

export function ExternalLaborSheet({
  orderId,
  item,
  open,
  onOpenChange,
  surface = "dialog",
}: {
  orderId: string
  item: ExternalLaborFormItem | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Telefonda alt sayfa, masaüstünde diyalog — seçimi çağıran yapar (#1061). */
  surface?: FormSurfaceKind
}) {
  const router = useRouter()
  const editing = item != null
  const [name, setName] = useState(item?.name ?? "")
  const [supplierName, setSupplierName] = useState(item?.supplierName ?? "")
  const [price, setPrice] = useState(
    item?.purchasePriceKurus != null ? String(item.purchasePriceKurus / 100) : "",
  )
  const [note, setNote] = useState(item?.note ?? "")
  const [purchasedAt, setPurchasedAt] = useState(item ? isoToTr(item.purchasedAt ?? item.createdAt) : formatTrDate(new Date()))
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  function close() {
    onOpenChange(false)
  }

  async function handleSubmit() {
    setError(null)
    if (!name.trim()) {
      setError("İşçilik adı zorunludur")
      return
    }
    if (price.trim() && parseTRYToKurus(price) == null) {
      setError("Geçerli bir tutar giriniz")
      return
    }

    // Grid'in boş dış-işçilik taslağıyla aynı sözleşme: miktar 1, KDV'siz,
    // manuel kaynak. Tutar alış fiyatıdır, NET yazılır (kuruş); boşsa
    // gönderilmez (düzenlemede mevcut değer korunur).
    const fd = new FormData()
    fd.set("name", name.trim())
    const priceKurus = price.trim() ? parseTRYToKurus(price) : null
    if (priceKurus != null) fd.set("purchasePriceKurus", String(priceKurus))
    fd.set("supplierName", supplierName.trim())
    fd.set("note", note.trim())
    fd.set("purchasedAt", purchasedAt)
    if (!editing) {
      fd.set("serviceOrderId", orderId)
      fd.set("type", "external_labor")
      fd.set("quantity", "1")
      fd.set("source", "manual")
      fd.set("includeVat", "false")
    }

    setSubmitting(true)
    try {
      const res = await branchFetch(
        editing ? `/api/orders/items?id=${item.id}&orderId=${orderId}` : "/api/orders/items",
        { method: editing ? "PATCH" : "POST", body: fd },
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || "Kaydedilemedi")
        return
      }
      close()
      toast.success(editing ? "Dış işçilik güncellendi" : "Dış işçilik eklendi")
      router.refresh()
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Bağlantı hatası, lütfen tekrar deneyin"))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <FormSurface
      surface={surface}
      open={open}
      onOpenChange={(o) => { if (!o) close() }}
      title={editing ? "Dış İşçiliği Düzenle" : "Dış İşçilik Ekle"}
      description={
        editing
          ? "Dışarıda yaptırılan işin bilgilerini güncelle."
          : "Araca dışarıda yaptırdığın işi araç kabulüne kalem olarak ekle. Müşteri fiyatını ofis belirler."
      }
      dialogClassName="sm:max-w-sm"
      footer={
        <div className="flex gap-2">
          <Button variant="foreground"
            type="button"
            size="lg"
            className="flex-1 touch-manipulation"
            disabled={submitting || !name.trim()}
            onClick={handleSubmit}
          >
            <Send className="size-3.5" />
            {submitting ? "Kaydediliyor…" : editing ? "Değişiklikleri Kaydet" : "Kalem Olarak Ekle"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="touch-manipulation"
            disabled={submitting}
            onClick={close}
          >
            İptal
          </Button>
        </div>
      }
    >
      <div className="space-y-3 py-1">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1">
          <label htmlFor="external-labor-name" className="text-xs font-medium text-muted-foreground">
            İşçilik *
          </label>
          <Input
            id="external-labor-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={200}
            placeholder="Ör. Rot balans ayarı"
            disabled={submitting}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="external-labor-supplier" className="text-xs font-medium text-muted-foreground">
            Nerede yaptırıldı
          </label>
          <Input
            id="external-labor-supplier"
            value={supplierName}
            onChange={(e) => setSupplierName(e.target.value)}
            maxLength={160}
            placeholder="Firma (opsiyonel)"
            disabled={submitting}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="external-labor-price" className="text-xs font-medium text-muted-foreground">
            Alış fiyatı (₺, KDV hariç)
          </label>
          {/* inputMode="decimal": mobil klavyede virgül/nokta çıkar. Türkçe
              "1.250,50" biçimi parseTRYToKurus ile çevrilir. */}
          <Input
            id="external-labor-price"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            maxLength={20}
            placeholder="0,00"
            disabled={submitting}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Tarih</label>
          <DatePicker value={purchasedAt} onChange={setPurchasedAt} disabled={submitting} />
        </div>

        <div className="space-y-1">
          <label htmlFor="external-labor-note" className="text-xs font-medium text-muted-foreground">
            Not
          </label>
          <Input
            id="external-labor-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="Ör. ön takım, fişi alındı (opsiyonel)"
            disabled={submitting}
          />
        </div>
      </div>
    </FormSurface>
  )
}
