"use client"

// react-hook-form `form.watch()` React Compiler tarafından memoize edilemiyor;
// bilinen, güvenli kullanım (docs/agent-workflows/repo-guardrails.md §1).
/* eslint-disable react-hooks/incompatible-library */

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { ChevronDown, Package, PackageSearch, Search } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from "@/components/ui/autocomplete"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { DatePicker } from "@/components/ui/date-picker"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, useFormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { HideOnSheetKeyboard } from "@/components/shared/bottom-sheet"
import { FormSurface, type FormSurfaceKind } from "@/components/shared/form-surface"
import { OrderItemUnitCombobox } from "@/components/orders/order-item-unit-combobox"
import { useAddonAccess, useTecdocTypeId } from "@/components/billing/addon-access"
import { PartBoxCapture } from "@/components/parts/part-box-capture"
import { GetirbakimSourceDialog } from "@/components/parts/getirbakim-source-dialog"
import { PartSearchInput, SHEET_COLLISION } from "@/components/parts/part-search-input"
import { CatalogLockedNote } from "@/components/parts/tecdoc-part-picker"
import { CatalogUnlinkedCard, VinLinkPrompt } from "@/components/parts/vin-link-prompt"
import type { PickerVehicle } from "@/components/parts/tecdoc-part-picker"
import { SupplierAutocompleteField } from "@/components/suppliers/supplier-autocomplete-field"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { formatTrDate } from "@/lib/format-date"
import { kurusToLira, parseTRYToKurus } from "@/lib/money"
import { partNameWithBrand } from "@/lib/ocr/part-box-result"
import {
  brandKey,
  CODE_LOOKUP_MIN_LEN,
  type PartBrandOption,
  type PartCodeLookupResult,
} from "@/lib/parts/brand-code-lookup"
import {
  buildPurchaseFormData,
  fillFromBakimx,
  fillFromCatalogArticle,
  fillFromGetirbakim,
  fillFromGetirbakimText,
  fillFromLookup,
  fillFromStock,
  isCatalogNameLocked,
  MANUAL_IDENTITY,
  needsStockFitConfirm,
  stockLineDraft,
  type PartFill,
  type PartLineDraft,
} from "@/lib/parts/part-add-draft"
import type { GetirbakimSourceChoice } from "@/lib/parts/getirbakim-source"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import { normalizePartNo, type StockPartLite } from "@/lib/parts/suggestions"
import { useVehiclePartsPrefetch } from "@/lib/parts/use-vehicle-parts-prefetch"
import { typedResolver } from "@/lib/validations/resolver"
import { partAddFormSchema, type PartAddFormValues } from "@/lib/validations/order"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

/** Ofiste/teknisyende "Dışarıdan alındı" kaynağının ihtiyaç duyduğu bağlam (#1070). */
export type PartPurchaseContext = {
  suppliers: Array<{ id: string; name: string }>
  technicians: Array<{ id: string; fullName: string; role: string }>
  defaultTechnicianId: string | null
}

export type PartAddSource = PartAddFormValues["source"]

/** Kalem eklenirken çağırana iletilen bağlam (#1149). */
export type PartAddLineOptions = {
  /** Kalem "GetirBakım'dan sipariş et" yoluyla eklendi: çağıran sipariş adımını açabilir. */
  getirbakimChoice?: GetirbakimSourceChoice
}

const SOURCE_LABELS: Record<PartAddSource, string> = {
  stock: "Stoktan",
  purchase: "Dışarıdan alındı",
}

const FILL_KIND_LABELS = {
  manual: null,
  stock: "Stok kartı",
  catalog: "Araç kataloğu",
  bakimx: "BakımX kataloğu",
  getirbakim: "GetirBakım",
} as const

/**
 * Marka girdisi: Base UI girdi kimliğini kendi üretir; `FormLabel`in `htmlFor`ı
 * tutsun diye form-öğesi kimliği açıkça verilir (etiket → girdi ilişkisi).
 */
function BrandAutocompleteInput({ onBlur }: { onBlur: () => void }) {
  const { error, formItemId, formDescriptionId, formMessageId } = useFormField()
  return (
    <AutocompleteInput
      render={<Input />}
      id={formItemId}
      placeholder="Örn. BOSCH"
      autoComplete="off"
      aria-invalid={!!error}
      aria-describedby={error ? `${formDescriptionId} ${formMessageId}` : formDescriptionId}
      onBlur={onBlur}
    />
  )
}

const CODE_LOOKUP_DEBOUNCE_MS = 300

/** Marka + kod çifti → karşılaştırma anahtarı (büyük/küçük harf, aksan, ayraç duyarsız). */
function lookupKey(brand: string, sku: string): string {
  return `${brandKey(brand)}|${normalizePartNo(sku)}`
}

function liraText(kurus: number): string {
  return String(kurusToLira(kurus))
}

/**
 * "Parça ekle" — tek form (#1148). İki kaynak: **Stoktan** (kalem iş emrine
 * doğrudan eklenir; stok kartına bağlıysa sunucu stoğu düşer) ve **Dışarıdan
 * alındı** (dış alım kaydı; yalnız Tedarikçi + Maliyet fiyatı ek alan). Marka
 * seçilince Stok kodu açılır; kayıtlı bir kod bulunursa ürün adı Açıklama'ya,
 * görseli yanına gelir. Seçim/arama formu DOLDURUR, kalem yalnız "Ekle" ile eklenir.
 *
 * Yüzeyi (alt sayfa / diyalog) kendisi çizer ve çağıran yalnız açık olduğunda
 * bağlar (kapanınca söküldüğü için form durumu her açılışta temizdir). İptal
 * formu kapatır; kaynak değişimi formun içindeki anahtardan yapılır.
 *
 * Kimlik/stok kuralları saftır ve `part-add-draft.ts`te testlidir: dış alım kalemi
 * ASLA `partId`/`bakimxProductId` taşımaz.
 */
export function PartAddForm({
  surface,
  onClose,
  onCloseAutoFocus,
  orderId,
  vehicle,
  onAddStockLine,
  addError,
  purchase,
  initialSource,
}: {
  surface: FormSurfaceKind
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
  orderId: string | null
  vehicle: PickerVehicle | undefined
  /** Verilmezse "Stoktan" kaynağı sunulmaz (ör. yalnız dış alım talebi yetkisi). */
  onAddStockLine?: (draft: PartLineDraft, options?: PartAddLineOptions) => Promise<boolean>
  /** Stok kalemi eklenemeyince sunucunun mesajı (ör. yetersiz stok). */
  addError?: string | null
  /** Verilmezse "Dışarıdan alındı" kaynağı sunulmaz. */
  purchase: PartPurchaseContext | null
  initialSource?: PartAddSource
}) {
  const router = useRouter()
  const canPurchase = purchase != null && orderId != null
  const canStock = onAddStockLine != null
  const sources: PartAddSource[] = [...(canStock ? (["stock"] as const) : []), ...(canPurchase ? (["purchase"] as const) : [])]
  const startSource: PartAddSource =
    initialSource && sources.includes(initialSource) ? initialSource : (sources[0] ?? "stock")

  const form = useForm<PartAddFormValues>({
    resolver: typedResolver(partAddFormSchema),
    defaultValues: {
      source: startSource,
      brand: "",
      sku: "",
      name: "",
      quantity: "1",
      unit: "adet",
      unitPrice: "",
      supplierName: "",
      supplierId: "",
      purchasePrice: "",
      purchasedAt: formatTrDate(new Date()),
      purchasedById: purchase?.defaultTechnicianId ?? "",
    },
  })

  const source = form.watch("source")
  const brandValue = form.watch("brand")
  const skuValue = form.watch("sku")
  const quantityValue = form.watch("quantity")
  const isPurchase = source === "purchase"

  const access = useAddonAccess()
  const catalogLocked = !access.has("partsCatalog")
  const tecdocTypeId = useTecdocTypeId(vehicle?.catalogVehicleTypeId)
  const linked = tecdocTypeId != null
  const { refreshSignal, handleResultsCount } = useVehiclePartsPrefetch(linked, vehicle?.id)

  const [brands, setBrands] = useState<PartBrandOption[]>([])
  const [searchText, setSearchText] = useState("")
  const [searchOpen, setSearchOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [boxFile, setBoxFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  // #157: araca bağlı olmayan stok kartı için Ekle öncesi onay (bekleyen form değerleri).
  const [fitConfirm, setFitConfirm] = useState<PartAddFormValues | null>(null)
  // #1149: seçilen GetirBakım ürünü için "Parça nereden gelecek?" penceresi.
  const [sourcePick, setSourcePick] = useState<{ product: GetirbakimProduct; stockPart: StockPartLite | null } | null>(null)
  const [brokenImages, setBrokenImages] = useState<ReadonlySet<string>>(new Set())

  // Marka + kod aramasının sonucu. `key` hangi marka/kod çiftine ait olduğunu
  // söyler: kullanıcı değer değiştirince eski sonucun kimliği kalemden DÜŞER.
  const [resolved, setResolved] = useState<{ key: string; fill: PartFill | null } | null>(null)
  const resolvedKeyRef = useRef<string | null>(null)
  // Forma kendimizin yazdığı ad/fiyat: kullanıcı elle değiştirdiyse üzerine yazılmaz.
  const autoNameRef = useRef("")
  const autoPriceRef = useRef("")

  const currentKey = lookupKey(brandValue, skuValue)
  const lookupEligible =
    brandValue.trim() !== "" && normalizePartNo(skuValue).length >= CODE_LOOKUP_MIN_LEN
  const debouncedKey = useDebouncedValue(currentKey, lookupEligible ? CODE_LOOKUP_DEBOUNCE_MS : 0)
  const fill = resolved?.key === currentKey ? resolved.fill : null

  function storeResolved(next: { key: string; fill: PartFill | null }) {
    resolvedKeyRef.current = next.key
    setResolved(next)
  }

  /** Bir seçim/arama sonucunu forma yazar; kalem yine yalnız "Ekle" ile eklenir. */
  function applyFill(next: PartFill) {
    storeResolved({ key: lookupKey(next.brand, next.sku), fill: next })
    form.setValue("brand", next.brand, { shouldValidate: true })
    form.setValue("sku", next.sku, { shouldValidate: true })
    form.setValue("name", next.name, { shouldValidate: true })
    form.setValue("unit", next.unit)
    autoNameRef.current = next.name
    if (next.unitPriceKurus != null) {
      const text = liraText(next.unitPriceKurus)
      form.setValue("unitPrice", text, { shouldValidate: true })
      autoPriceRef.current = text
    } else if (form.getValues("unitPrice") === autoPriceRef.current) {
      // Önceki seçimin otomatik fiyatı yeni parçaya taşınmaz (elle girilen korunur).
      form.setValue("unitPrice", "", { shouldValidate: true })
      autoPriceRef.current = ""
    }
  }

  function applyLookupHit(result: PartCodeLookupResult, key: string) {
    const next = fillFromLookup(result)
    storeResolved({ key, fill: next })
    const currentName = form.getValues("name")
    if (!currentName.trim() || currentName === autoNameRef.current) {
      form.setValue("name", next.name, { shouldValidate: true })
      autoNameRef.current = next.name
    }
    const currentPrice = form.getValues("unitPrice")
    if (next.unitPriceKurus != null && (!currentPrice.trim() || currentPrice === autoPriceRef.current)) {
      const text = liraText(next.unitPriceKurus)
      form.setValue("unitPrice", text, { shouldValidate: true })
      autoPriceRef.current = text
    }
    form.setValue("unit", next.unit)
  }

  // Marka listesi: form açılınca bir kez (stok + BakımX + araca bağlıysa katalog).
  useEffect(() => {
    const controller = new AbortController()
    const qs = tecdocTypeId != null ? `?vehicleTypeId=${tecdocTypeId}` : ""
    branchFetch(`/api/parts/brands${qs}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { brands: [] }))
      .then((data: { brands?: PartBrandOption[] }) => setBrands(data.brands ?? []))
      .catch(() => {})
    return () => controller.abort()
  }, [tecdocTypeId])

  // Marka + Stok kodu birebir arama (debounce). Sonuç yoksa serbest girişe devam.
  // Yalnız canlı anahtar ve gecikmeli anahtar eşitken istek atılır: yazarken önceki
  // cleanup isteği iptal eder, bayat yanıt ad/fiyat yazamaz.
  useEffect(() => {
    if (!lookupEligible || debouncedKey !== currentKey) return
    const key = currentKey
    if (resolvedKeyRef.current === key) return
    const controller = new AbortController()
    void (async () => {
      try {
        const qs = new URLSearchParams({ brand: brandValue.trim(), code: skuValue.trim() })
        if (tecdocTypeId != null) qs.set("vehicleTypeId", String(tecdocTypeId))
        const res = await branchFetch(`/api/parts/lookup?${qs}`, { signal: controller.signal })
        const data: { result?: PartCodeLookupResult | null } = res.ok ? await res.json() : {}
        if (controller.signal.aborted) return
        if (data.result) {
          applyLookupHit(data.result, key)
        } else {
          storeResolved({ key, fill: null })
          if (autoNameRef.current && form.getValues("name") === autoNameRef.current) {
            form.setValue("name", "")
            autoNameRef.current = ""
          }
        }
      } catch {
        // Ağ hatası: form serbest girişe devam eder (Ekle kilidi açılsın diye
        // sonuç "bulunamadı" sayılır). İptal edilmiş istek sonuç yazmaz.
        if (!controller.signal.aborted) storeResolved({ key, fill: null })
      }
    })()
    return () => controller.abort()
    // Tetikleyici yalnız marka/kod/araç; yardımcılar her render yeniden kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, debouncedKey, lookupEligible, tecdocTypeId])

  const brandNames = useMemo(() => brands.map((b) => b.name), [brands])
  const imageUrl = fill?.imageUrl && !brokenImages.has(fill.imageUrl) ? fill.imageUrl : null
  const stockQty = !isPurchase ? (fill?.stockQty ?? null) : null
  const quantityNumber = Number(quantityValue.replace(",", "."))
  const stockShort = stockQty != null && Number.isFinite(quantityNumber) && quantityNumber > stockQty
  const nameLocked = fill != null && isCatalogNameLocked(source, fill.identity)
  // Geçerli marka+kod için arama bitmeden Ekle basılırsa eşleşen stok kartı
  // manuel satır olarak eklenirdi (stok düşmez): arama sürerken Ekle kapalıdır.
  const lookupPending = lookupEligible && resolved?.key !== currentKey
  const kindLabel = fill ? FILL_KIND_LABELS[fill.identity.kind] : null
  const shownError = error ?? addError ?? null

  // Sunucu BakımX/GetirBakım kaleminin adını ürün kaydından yazar: form aynısını gösterir.
  useEffect(() => {
    if (nameLocked && fill && form.getValues("name") !== fill.name) {
      form.setValue("name", fill.name, { shouldValidate: true })
      autoNameRef.current = fill.name
    }
    // `form` kararlı; tetikleyici yalnız kilit durumu ve sonuç.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameLocked, fill])

  async function onSubmit(values: PartAddFormValues) {
    setError(null)
    const quantity = Number(values.quantity.replace(",", "."))
    // Satış fiyatı alanı yalnız `order.edit` yetkisiyle (onAddStockLine) sunulur.
    const unitPriceKurus = canStock && values.unitPrice ? parseTRYToKurus(values.unitPrice) : null
    const identity = fill?.identity ?? MANUAL_IDENTITY
    const line = {
      name: values.name,
      sku: values.sku,
      brand: values.brand,
      unit: values.unit,
      quantity,
      unitPriceKurus,
    }

    if (values.source === "stock") {
      if (!onAddStockLine) return
      if (needsStockFitConfirm(values.source, identity) && fitConfirm == null) {
        setFitConfirm(values)
        return
      }
      // GetirBakım kimliği yalnız "GetirBakım'dan sipariş et" yolunda oluşur.
      const options: PartAddLineOptions | undefined =
        identity.kind === "getirbakim" ? { getirbakimChoice: "order" } : undefined
      if (await onAddStockLine(stockLineDraft(line, identity), options)) onClose()
      return
    }

    if (!orderId) return
    const body = buildPurchaseFormData(
      {
        ...line,
        orderId,
        purchasePriceKurus: parseTRYToKurus(values.purchasePrice) ?? 0,
        supplierName: values.supplierName,
        supplierId: values.supplierId,
        purchasedAt: values.purchasedAt,
        purchasedById: values.purchasedById,
        file: boxFile,
      },
      identity,
    )
    try {
      const res = await branchFetch("/api/orders/purchases", { method: "POST", body })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || "Kaydedilemedi")
        return
      }
      toast.success(`${values.name.trim()} dış alım olarak eklendi`)
      onClose()
      router.refresh()
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Bağlantı hatası, lütfen tekrar deneyin"))
    }
  }

  const submitting = form.formState.isSubmitting

  return (
    <FormSurface
      surface={surface}
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title="Parça ekle"
      description="Kalem, Ekle seçilince araç kabulüne eklenir."
      dialogClassName="sm:max-w-md"
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <div className="flex gap-2">
          <Button type="submit" form="part-add-form" variant="foreground" size="lg" className="flex-1 touch-manipulation" disabled={submitting || lookupPending}>
            {submitting ? "Ekleniyor…" : "Ekle"}
          </Button>
          <Button type="button" variant="outline" size="lg" className="touch-manipulation" disabled={submitting} onClick={onClose}>
            İptal
          </Button>
        </div>
      }
    >
      <Form {...form}>
        <div className="space-y-3 py-1">
          {shownError && (
            <Alert variant="destructive">
              <AlertDescription>{shownError}</AlertDescription>
            </Alert>
          )}

          {sources.length > 1 && (
            <HideOnSheetKeyboard>
            <ToggleGroup
              type="single"
              variant="segment"
              size="control"
              className="w-full"
              value={source}
              onValueChange={(value) => {
                if (value) form.setValue("source", value as PartAddSource, { shouldValidate: form.formState.isSubmitted })
              }}
              aria-label="Parça kaynağı"
            >
              {sources.map((value) => (
                <ToggleGroupItem key={value} value={value} className="flex-1">
                  {SOURCE_LABELS[value]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            </HideOnSheetKeyboard>
          )}

          {/* Katalog bağı yoksa/kapalıysa tek satırlık not (#1099 kartı); klavyede gizlenir. */}
          {catalogLocked && access.showUpsell && (
            <HideOnSheetKeyboard>
              <CatalogLockedNote showUpsell />
            </HideOnSheetKeyboard>
          )}
          {!linked && !catalogLocked && (
            <HideOnSheetKeyboard>
              {vehicle ? <VinLinkPrompt vehicle={vehicle} variant="card" /> : <CatalogUnlinkedCard />}
            </HideOnSheetKeyboard>
          )}

          {/* Ada göre ara: formun DIŞINDA — arama kutusundaki Enter formu göndermesin. */}
          <Collapsible open={searchOpen} onOpenChange={setSearchOpen}>
            <HideOnSheetKeyboard>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="outline" size="row" className="w-full justify-between text-foreground">
                  <span className="flex items-center gap-2">
                    <Search className="size-4" />
                    Ada göre ara
                  </span>
                  <ChevronDown className={`size-4 transition-transform ${searchOpen ? "rotate-180" : ""}`} />
                </Button>
              </CollapsibleTrigger>
            </HideOnSheetKeyboard>
            <CollapsibleContent className="pt-2">
              <PartSearchInput
                value={searchText}
                sku={null}
                vehicleTypeId={tecdocTypeId}
                placeholder="Parça no, adı, marka veya OEM ara…"
                plain
                onNameChange={setSearchText}
                onSelectArticle={(a) => pickFill(fillFromCatalogArticle(a))}
                onSelectStockPart={(p) => pickFill(fillFromStock(p))}
                onSelectBakimxProduct={(p) => pickFill(fillFromBakimx(p))}
                askGetirbakimSource
                onSelectGetirbakimProduct={(p, stockPart) => {
                  // Stok yetkisi varsa kaynak sorulur; yalnız dış alım yetkisinde tek yol bellidir.
                  if (canStock) {
                    setSourcePick({ product: p, stockPart })
                    return
                  }
                  form.setValue("source", "purchase")
                  pickFill(fillFromGetirbakimText(p))
                }}
                onClear={() => setSearchText("")}
                showClear={!!searchText}
                refreshSignal={refreshSignal}
                onResultsCount={handleResultsCount}
              />
            </CollapsibleContent>
          </Collapsible>

          <form id="part-add-form" onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <FormField
                control={form.control}
                name="brand"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Marka</FormLabel>
                    <Autocomplete
                      items={brandNames}
                      value={field.value}
                      autoHighlight
                      openOnInputClick
                      onValueChange={(next: string) => field.onChange(next)}
                    >
                      <BrandAutocompleteInput onBlur={field.onBlur} />
                      <AutocompleteContent collisionAvoidance={surface === "sheet" ? SHEET_COLLISION : undefined}>
                        <AutocompleteEmpty>Kayıtlı marka yok — serbest yazabilirsiniz</AutocompleteEmpty>
                        <AutocompleteList>
                          {(name: string) => (
                            <AutocompleteItem key={name} value={name}>
                              {name}
                            </AutocompleteItem>
                          )}
                        </AutocompleteList>
                      </AutocompleteContent>
                    </Autocomplete>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="sku"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Stok kodu</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        disabled={!brandValue.trim()}
                        placeholder={brandValue.trim() ? "Örn. 0 986 AF0 020" : "Önce marka"}
                        autoComplete="off"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Açıklama *</FormLabel>
                  <div className="flex items-center gap-2">
                    <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white md:size-9">
                      {imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={imageUrl}
                          alt=""
                          loading="lazy"
                          className="size-full object-contain"
                          onError={() => setBrokenImages((prev) => new Set(prev).add(imageUrl))}
                        />
                      ) : fill ? (
                        <PackageSearch className="size-5 text-muted-foreground" aria-hidden="true" />
                      ) : (
                        <Package className="size-5 text-muted-foreground" aria-hidden="true" />
                      )}
                    </div>
                    <FormControl>
                      <Input {...field} readOnly={nameLocked} placeholder="Parça adı" autoComplete="off" />
                    </FormControl>
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {kindLabel && (
              <p className="text-xs text-muted-foreground-strong">
                {kindLabel}
                {stockQty != null && (
                  <>
                    {" · "}
                    <span className={stockShort ? "font-medium text-warning-strong" : undefined}>
                      Stokta: {stockQty}
                      {stockShort && " (yetersiz)"}
                    </span>
                  </>
                )}
                {nameLocked && " · ad katalog kaydından gelir"}
              </p>
            )}

            <div className={isPurchase ? (canStock ? "grid grid-cols-2 gap-2" : "grid grid-cols-1 gap-2") : "grid grid-cols-3 gap-2"}>
              <FormField
                control={form.control}
                name="quantity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Miktar</FormLabel>
                    <FormControl>
                      <Input {...field} inputMode="decimal" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {!isPurchase && (
                <FormField
                  control={form.control}
                  name="unit"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Birim</FormLabel>
                      <OrderItemUnitCombobox value={field.value} onValueChange={field.onChange} />
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {canStock && (
                <FormField
                  control={form.control}
                  name="unitPrice"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Birim fiyat</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" placeholder="0,00" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            {isPurchase && purchase && (
              <div className="grid grid-cols-2 gap-2">
                <FormField
                  control={form.control}
                  name="supplierName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tedarikçi</FormLabel>
                      <SupplierAutocompleteField
                        suppliers={purchase.suppliers}
                        value={field.value}
                        onChange={field.onChange}
                        onSelectSupplier={(id) => form.setValue("supplierId", id ?? "")}
                        placeholder="Seç veya yaz"
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="purchasePrice"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Maliyet fiyatı *</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" placeholder="0,00" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}

            {isPurchase && purchase && (
              <Collapsible open={detailOpen} onOpenChange={setDetailOpen}>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="outline" size="row" className="w-full justify-between text-foreground">
                    <span>Detay</span>
                    <ChevronDown className={`size-4 transition-transform ${detailOpen ? "rotate-180" : ""}`} />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent keepMounted className="space-y-3 pt-3">
                  <div className="grid grid-cols-2 gap-2">
                    <FormField
                      control={form.control}
                      name="purchasedAt"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Alış tarihi</FormLabel>
                          <DatePicker value={field.value} onChange={field.onChange} />
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    {purchase.technicians.length > 0 && (
                      <FormField
                        control={form.control}
                        name="purchasedById"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Alan teknisyen</FormLabel>
                            <Select value={field.value} onValueChange={field.onChange}>
                              <FormControl>
                                <SelectTrigger className="w-full">
                                  <SelectValue placeholder="Seçiniz" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {purchase.technicians.map((t) => (
                                  <SelectItem key={t.id} value={t.id}>
                                    {t.fullName}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}
                  </div>
                  <PartBoxCapture
                    onFileChange={setBoxFile}
                    onPickName={(name) => form.setValue("name", name, { shouldValidate: true })}
                    onPickNameWithBrand={(name, brand) => {
                      form.setValue("name", partNameWithBrand(name, brand), { shouldValidate: true })
                      form.setValue("brand", brand, { shouldValidate: true })
                    }}
                    onPickSku={(sku) => form.setValue("sku", sku, { shouldValidate: true })}
                  />
                </CollapsibleContent>
              </Collapsible>
            )}
          </form>
        </div>
      </Form>

      {sourcePick && (
        <GetirbakimSourceDialog
          surface={surface}
          product={sourcePick.product}
          stockPart={sourcePick.stockPart}
          canStock={canStock}
          canPurchase={canPurchase}
          hasOrder={orderId != null}
          onClose={() => setSourcePick(null)}
          onChoose={(choice, stockPart) => {
            const product = sourcePick.product
            setSourcePick(null)
            chooseGetirbakimSource(choice, product, stockPart)
          }}
        />
      )}

      {/* #157 — araca bağlı olmayan stok kartında onay. Stok adedi burada görünür:
          sunucu stok yetmezse eklemeyi reddediyor, kullanıcı bunu önceden görsün. */}
      <AlertDialog open={fitConfirm != null} onOpenChange={(open) => { if (!open) setFitConfirm(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bu parça bu araca bağlı değil</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{fitConfirm?.name}</span> kendi stok
              kartlarınızdan geliyor; aracın katalog listesinde yer almıyor. Uygun olduğundan emin
              misiniz?
              {fitConfirm != null && stockQty != null && (
                <span className="mt-2 block">
                  Mevcut stok: {stockQty} {fitConfirm.unit}
                  {stockQty <= 0 && " — stok yok, ekleme reddedilebilir."}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={() => void form.handleSubmit(onSubmit)()}>Yine de ekle</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FormSurface>
  )

  /**
   * Kaynak penceresinin seçimi → form dolgusu (#1149). Yalnız "GetirBakım'dan sipariş
   * et" GetirBakım kimliği taşır; diğer yollarda GetirBakım yalnız metin verir ve
   * kalem GetirBakım kalemi olmaz. Dış alımda Tedarikçi ve Maliyet boş bırakılır.
   */
  function chooseGetirbakimSource(choice: GetirbakimSourceChoice, product: GetirbakimProduct, stockPart: StockPartLite | null) {
    if (choice === "other_supplier") {
      form.setValue("source", "purchase")
      pickFill(fillFromGetirbakimText(product))
      return
    }
    form.setValue("source", "stock")
    if (choice === "own_stock") pickFill(stockPart ? fillFromStock(stockPart) : fillFromGetirbakimText(product))
    else pickFill(fillFromGetirbakim(product))
  }

  function pickFill(next: PartFill) {
    applyFill(next)
    setSearchText("")
    setSearchOpen(false)
  }
}
