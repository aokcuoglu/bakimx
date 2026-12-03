"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Link2Off, Pencil, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DatePicker } from "@/components/ui/date-picker"
import { FormSurface, type FormSurfaceKind } from "@/components/shared/form-surface"
import { SupplierAutocompleteField } from "@/components/suppliers/supplier-autocomplete-field"
import { PartSearchInput } from "@/components/parts/part-search-input"
import { PartNumberMatchAlert } from "@/components/parts/part-number-match-alert"
import type { PickerVehicle } from "@/components/parts/tecdoc-part-picker"
import { kurusToLira, parseTRYToKurus } from "@/lib/money"
import { usePartNumberMatch } from "@/lib/parts/use-part-number-match"
import { purchaseMatchFields, type PurchaseMatch } from "@/lib/parts/purchase-match"
import { formatTrDate } from "@/lib/format-date"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

export type SupplierInfo = { id: string; name: string }

/** Düzenlenebilir dış alım kaydı — teknisyen kartındaki "Düzenle" bunu doldurur. */
export type PurchaseFormItem = {
  id: string
  name: string
  sku: string | null
  brand: string | null
  quantity: number
  purchasePriceKurus: number | null
  supplierName: string | null
  purchasedAt: string | null
  tecdocArticleId: number | null
}

/** Katalog bağı: parça listeden seçildiğinde ya da numara eşleştirildiğinde dolar. */
type CatalogLink = {
  tecdocArticleId: number | null
  category: string
  categoryId: number | null
  /** Bağın nasıl kurulduğu — kullanıcıya gösterilen etiket. */
  label: string
}

/** ISO → dd.MM.yyyy (DatePicker depolama biçimi). */
function isoToTr(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return formatTrDate(d)
}

/**
 * Kart üzerindeki kalem simgesi — kayıtlı dış alımı düzenler (BAK-84).
 */
export function EditPurchaseButton(props: {
  orderId: string
  vehicle: PickerVehicle
  suppliers: SupplierInfo[]
  item: PurchaseFormItem
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => setOpen(true)}
        aria-label={`${props.item.name} — dışarıdan alınan parçayı düzenle`}
        className="text-muted-foreground hover:text-foreground"
      >
        <Pencil className="size-4" />
      </Button>
      {open && (
        <PurchaseFormSheet
          {...props}
          open
          onOpenChange={setOpen}
        />
      )}
    </>
  )
}

/**
 * Dış alım KAYDINI DÜZENLEME yüzeyi (BAK-84). Yeni alım ekleme artık ofisle ortak
 * `PartAddForm` ("Parça ekle → Dışarıdan alındı", #1148) üzerinden yapılır.
 *
 * İki yeni davranış eskisine göre:
 *  1. Parça adı alanı artık serbest metin değil, "Yeni Parça Talebi" kutusuyla
 *     AYNI arama girdisi: araç şase bazlı TecDoc kataloğu + atölye stoğu. Listeden
 *     seçilen parça kalemi katalog bağıyla doldurur.
 *  2. Numara elle yazıldığında aynı numara üç
 *     kaynakta birden aranır ve BİREBİR eşleşme çıkarsa uyarı gösterilir. Uyarı
 *     ENGEL DEĞİLDİR: katalogda olmayan parça bugünkü gibi elle kaydedilir.
 *
 * Sunucu tarafı (`addPurchaseItemAction` / `updatePurchaseItemAction`) katalog
 * bağı olarak yalnız `tecdocArticleId` yazar — gerekçesi purchase-match.ts'te.
 */
export function PurchaseFormSheet({
  orderId,
  vehicle,
  suppliers,
  item,
  open,
  onOpenChange,
  surface = "dialog",
  onCloseAutoFocus,
}: {
  orderId: string
  vehicle: PickerVehicle
  suppliers: SupplierInfo[]
  item: PurchaseFormItem
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Telefonda alt sayfa, masaüstünde diyalog — seçimi çağıran yapar (#1061). */
  surface?: FormSurfaceKind
  /** Diyalog kapanınca odağın döneceği yer. */
  onCloseAutoFocus?: (event: Event) => void
}) {
  const router = useRouter()
  const [name, setName] = useState(item.name ?? "")
  const [sku, setSku] = useState(item.sku ?? "")
  const [brand, setBrand] = useState(item.brand ?? "")
  const [link, setLink] = useState<CatalogLink | null>(
    item.tecdocArticleId != null
      ? { tecdocArticleId: item.tecdocArticleId, category: "", categoryId: null, label: "Araç kataloğuna bağlı" }
      : null,
  )
  const [supplierName, setSupplierName] = useState(item.supplierName ?? "")
  const [supplierId, setSupplierId] = useState<string | null>(null)
  const [quantity, setQuantity] = useState(String(item.quantity ?? 1))
  const [price, setPrice] = useState(
    item.purchasePriceKurus != null ? String(kurusToLira(item.purchasePriceKurus)) : "",
  )
  const [purchasedAt, setPurchasedAt] = useState(isoToTr(item.purchasedAt))
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // "Yok say" dedikten sonra aynı numara için uyarı bir daha açılmaz.
  const [dismissedNo, setDismissedNo] = useState<string | null>(null)

  const { matches, searching, sessionClosed: matchSessionClosed } = usePartNumberMatch({
    partNo: sku,
    vehicleTypeId: vehicle.catalogVehicleTypeId,
    // Bağ zaten kuruluysa ya da bu numara için "yok say" denmişse sorgu atılmaz.
    enabled: link == null && dismissedNo !== sku.trim(),
  })

  function applyMatch(match: PurchaseMatch) {
    const fields = purchaseMatchFields(match)
    setName(fields.name)
    setSku(fields.sku)
    setBrand(fields.brand)
    setLink({
      tecdocArticleId: fields.tecdocArticleId,
      category: fields.category,
      categoryId: fields.categoryId,
      label:
        match.kind === "catalog"
          ? "Araç kataloğuyla eşleştirildi"
          : match.kind === "bakimx"
            ? "BakımX kataloğundan dolduruldu"
            : "Stok kartınızdan dolduruldu",
    })
  }

  function clearLink() {
    setLink(null)
    setDismissedNo(sku.trim())
  }

  /** Numara elle değişince katalog bağı geçersizleşir — yanlış parçaya bağlı kalmasın. */
  function onSkuChange(next: string) {
    setSku(next)
    if (link) setLink(null)
    setDismissedNo(null)
  }

  function close() {
    onOpenChange(false)
  }

  async function handleSubmit() {
    setError(null)
    if (!name.trim()) {
      setError("Parça adı zorunludur")
      return
    }
    const priceKurus = price.trim() ? parseTRYToKurus(price) : 0
    if (priceKurus == null) {
      setError("Geçerli bir alış fiyatı giriniz")
      return
    }

    const fd = new FormData()
    fd.set("name", name.trim())
    fd.set("sku", sku.trim())
    fd.set("brand", brand.trim())
    fd.set("quantity", quantity || "1")
    fd.set("purchasePriceKurus", String(priceKurus))
    fd.set("purchasedAt", purchasedAt)
    // Boş string alanı temizler (şemada nullable) — eşleşme kaldırılınca bağ düşer.
    fd.set("tecdocArticleId", link?.tecdocArticleId != null ? String(link.tecdocArticleId) : "")
    // Kategori YALNIZ bağ varken yazılır: alan gönderilmeyince sunucu ona hiç
    // dokunmaz (kısmi güncelleme). Bağsız düzenlemede boş göndermek, masadan
    // elle girilmiş bir kategoriyi sessizce silerdi.
    if (link) {
      fd.set("category", link.category)
      fd.set("categoryId", link.categoryId != null ? String(link.categoryId) : "")
    }

    const url = `/api/orders/purchases?id=${item.id}&orderId=${orderId}`
    if (supplierId || supplierName.trim() !== (item.supplierName ?? "")) {
      // Tedarikçi alanı ancak GERÇEKTEN değiştiyse gönderilir. Aksi halde
      // dokunulmamış bir formda kayıtlı `supplierId` bağı düşerdi (formda
      // taşınmıyor). Ad elle değiştirilip listeden seçim yapılmadıysa eski bağ
      // bilerek temizlenir — görünen ad ile kayıtlı tedarikçi çelişmesin
      // (masa tarafındaki satın alma detayıyla aynı kural).
      fd.set("supplierName", supplierName.trim())
      fd.set("supplierId", supplierId || "")
    }

    setSubmitting(true)
    try {
      const res = await branchFetch(url, { method: "PATCH", body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || "Kaydedilemedi")
        setSubmitting(false)
        return
      }
      close()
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
      title="Dış alımı düzenle"
      description="Parça bilgilerini güncelleyin; kalem araç kabulünde aynı anda değişir."
      dialogClassName="sm:max-w-md"
      onCloseAutoFocus={onCloseAutoFocus}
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
            {submitting ? "Kaydediliyor…" : "Kaydet"}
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
          <label className="text-xs font-medium text-muted-foreground">Parça adı *</label>
          {/* "Yeni Parça Talebi" ile AYNI arama: araca uygun katalog + atölye stoğu.
              Katalogda olmayan parça yazılmaya devam edilebilir (serbest metin). */}
          <PartSearchInput
            value={name}
            sku={null}
            sessionClosed={matchSessionClosed}
            vehicleTypeId={vehicle.catalogVehicleTypeId}
            placeholder="Parça no, adı, marka veya OEM ara…"
            onNameChange={(v) => {
              setName(v)
              if (link) setLink(null)
            }}
            onSelectArticle={(a) => {
              setName(a.productName)
              setSku(a.articleNo)
              setBrand(a.supplierName || "")
              setDismissedNo(null)
              setLink({
                tecdocArticleId: a.tecdocArticleId,
                category: a.categoryName || "",
                categoryId: a.categoryId || null,
                label: "Araç kataloğundan seçildi",
              })
            }}
            onSelectStockPart={(p) => {
              setName(p.name)
              setSku(p.sku || p.oemNo || "")
              setBrand(p.brand || "")
              setDismissedNo(null)
              // Stok kartına KİMLİK bağı kurulmaz: partId stok düşümü tetiklerdi,
              // oysa parça dışarıdan alındı (bkz. purchase-match.ts).
              setLink({
                tecdocArticleId: null,
                category: "",
                categoryId: null,
                label: "Stok kartınızdan dolduruldu",
              })
            }}
            onClear={() => {
              setName("")
              setLink(null)
            }}
            showClear={!!name}
          />
        </div>

        {link && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
            <span className="text-xs font-medium text-primary">{link.label}</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={clearLink}
              className="-my-1 text-muted-foreground"
            >
              <Link2Off className="size-3.5" />
              Bağı kaldır
            </Button>
          </div>
        )}

        <div className="flex gap-2">
          <div className="flex-1 space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Parça no / OEM</label>
            <Input value={sku} onChange={(e) => onSkuChange(e.target.value)} placeholder="SKU / OEM" />
          </div>
          <div className="w-24 space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Miktar</label>
            <Input type="number" min="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </div>
        </div>

        {link == null && dismissedNo !== sku.trim() && (
          <PartNumberMatchAlert
            matches={matches}
            searching={searching}
            onApply={applyMatch}
            onDismiss={() => setDismissedNo(sku.trim())}
          />
        )}

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Marka</label>
          <Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Örn. BOSCH" />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Tedarikçi</label>
          <SupplierAutocompleteField
            suppliers={suppliers}
            value={supplierName}
            onChange={setSupplierName}
            onSelectSupplier={setSupplierId}
          />
        </div>

        <div className="flex gap-2">
          <div className="flex-1 space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Maliyet fiyatı</label>
            <Input
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0,00"
            />
          </div>
          <div className="flex-1 space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Alış tarihi</label>
            <DatePicker value={purchasedAt} onChange={setPurchasedAt} />
          </div>
        </div>
      </div>
    </FormSurface>
  )
}
