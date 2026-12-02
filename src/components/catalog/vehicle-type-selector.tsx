/* eslint-disable react-hooks/set-state-in-effect */
"use client"

import { useState, useEffect } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { toast } from "sonner"
import { partSearchIncludes } from "@/lib/tr-search"
import { MODEL_SEARCH_MAX_QUERY } from "@/lib/validations/vehicle-catalog"

type CatalogOption = { id: number; name: string }

interface VehicleTypeSelectorProps {
  selectedIds: number[]
  onChange: (ids: number[]) => void
  id?: string
  ref?: React.Ref<HTMLInputElement>
  "aria-invalid"?: boolean
  "aria-describedby"?: string
  /** Üç alanı saran grubun adı (FormLabel kimliği). */
  "aria-labelledby"?: string
}

/**
 * Base UI tek seçimde değer değişmese de `onValueChange` çağırır. Aynı markayı
 * yeniden seçmek bağımlı alanları sıfırlamamalı: yükleme efekti kimliğe bağlı,
 * kimlik değişmediği için tetiklenmez ve "yükleniyor" sonsuza kadar kalırdı.
 */
export function shouldResetDependents(current: CatalogOption | null, next: CatalogOption | null): boolean {
  return (current?.id ?? null) !== (next?.id ?? null)
}

/** Model araması yazmayı bırakınca bu kadar bekler (#1308). */
export const MODEL_SEARCH_DEBOUNCE_MS = 250

/** Türkçe I ve aksan tuzağına dayanıklı ad süzgeci; sunucu model aramasıyla aynı kural (#1124, #1308). */
export function filterCatalogOption(item: CatalogOption, query: string): boolean {
  return partSearchIncludes(item.name, query)
}

export function modelsUrl(brandId: number, query: string): string {
  const params = new URLSearchParams({ brandId: String(brandId) })
  const q = query.trim().slice(0, MODEL_SEARCH_MAX_QUERY)
  if (q) params.set("q", q)
  return "/api/admin/vehicle-catalog/models?" + params.toString()
}

/**
 * Base UI öğe seçiminde ve blur/temizlemede de `onInputValueChange` çağırır;
 * yalnız kullanıcının yazdığı metin sunucu sorgusu olur.
 */
export function modelQueryForInputChange(value: string, reason: string): string {
  return reason === "input-change" ? value : ""
}

export function modelLoadState(
  brandId: number | null,
  query: string,
  settled: { brandId: number; q: string } | null,
): "idle" | "loading" | "searching" | "ready" {
  if (brandId == null) return "idle"
  if (settled?.brandId !== brandId) return "loading"
  return settled.q === query.trim() ? "ready" : "searching"
}

export function modelPlaceholder(hasBrand: boolean, loading: boolean): string {
  if (!hasBrand) return "Önce marka seçin"
  if (loading) return "Modeller yükleniyor…"
  return "Model ara veya seç"
}

export function typePlaceholder(hasModel: boolean, loading: boolean): string {
  if (!hasModel) return "Önce model seçin"
  if (loading) return "Araç tipleri yükleniyor…"
  return "Araç tipi ara veya seç"
}

function CatalogCombobox({
  items,
  value,
  onValueChange,
  placeholder,
  emptyText,
  disabled,
  ariaLabel,
  loading,
  searching,
  onSearchChange,
  footer,
  ...inputProps
}: {
  items: CatalogOption[]
  value: CatalogOption | null
  onValueChange: (next: CatalogOption | null) => void
  placeholder: string
  emptyText: string
  disabled?: boolean
  ariaLabel: string
  loading?: boolean
  /** Sunucu araması sürüyor; alan kilitlenmez (odak kaybolmasın). */
  searching?: boolean
  /** Verilirse liste sunucuda süzülür: yazılan metin buraya gider. */
  onSearchChange?: (query: string) => void
  footer?: React.ReactNode
  id?: string
  ref?: React.Ref<HTMLInputElement>
  "aria-invalid"?: boolean
  "aria-describedby"?: string
}) {
  return (
    <Combobox
      items={items}
      value={value}
      onValueChange={onValueChange}
      itemToStringLabel={(o: CatalogOption) => o.name}
      isItemEqualToValue={(a: CatalogOption, b: CatalogOption) => a.id === b.id}
      // Sunucu araması: Base UI süzülmüş listeyi önbelleğe alıp geç gelen öğeleri göstermez, filter={null} şart.
      filter={onSearchChange ? null : filterCatalogOption}
      onInputValueChange={
        onSearchChange
          ? (value, details) => onSearchChange(modelQueryForInputChange(value, details.reason))
          : undefined
      }
      disabled={disabled}
    >
      <ComboboxInput
        className="w-full"
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-busy={loading || searching || undefined}
        {...inputProps}
      />
      <ComboboxContent>
        <ComboboxEmpty>{emptyText}</ComboboxEmpty>
        <ComboboxList>
          {(o: CatalogOption) => (
            <ComboboxItem key={o.id} value={o}>
              {o.name}
            </ComboboxItem>
          )}
        </ComboboxList>
        {footer}
      </ComboboxContent>
    </Combobox>
  )
}

/** Tek kimlik: aynı kesintide paralel yüklemeler tek toast gösterir. */
const CATALOG_LOAD_ERROR_TOAST_ID = "vehicle-catalog-load-error"

async function loadCatalog<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error(`Araç kataloğu isteği başarısız (${res.status}): ${url}`)
  return (await res.json()) as T
}

function reportLoadError(label: string, error: unknown) {
  console.error(label, error)
  toast.error("Araç kataloğu yüklenemedi", { id: CATALOG_LOAD_ERROR_TOAST_ID })
}

export function VehicleTypeSelector({ selectedIds, onChange, id, ref, "aria-labelledby": labelledBy, ...aria }: VehicleTypeSelectorProps) {
  const [brands, setBrands] = useState<CatalogOption[]>([])
  const [models, setModels] = useState<CatalogOption[]>([])
  const [types, setTypes] = useState<CatalogOption[]>([])
  const [selectedBrand, setSelectedBrand] = useState<CatalogOption | null>(null)
  const [selectedModel, setSelectedModel] = useState<CatalogOption | null>(null)
  const [selectedType, setSelectedType] = useState<CatalogOption | null>(null)
  const [typeNames, setTypeNames] = useState<Record<number, string>>({})
  const [modelQuery, setModelQuery] = useState("")
  const [modelsSettled, setModelsSettled] = useState<{ brandId: number; q: string } | null>(null)
  const [modelsHasMore, setModelsHasMore] = useState(false)
  const [loadingTypes, setLoadingTypes] = useState(false)

  // Declare fetch functions before useEffect to avoid "accessed before declaration" errors.
  // Admin route'ları (#1295): marka/model/tip küresel referans verisidir; atölye
  // route'ları iç personele 403 döner. Admin route'u branch_closed dönmez, bu
  // yüzden düz fetch (branchFetch'in "/" kurtarması admin için yanlış olurdu).
  // Her effect kendi AbortController'ını taşır: iptal edilen (eski seçim,
  // unmount) yükleme sessizce biter ve state'e yazmaz.
  const fetchBrands = async (signal: AbortSignal) => {
    try {
      const data = await loadCatalog<{ brands?: CatalogOption[] }>("/api/admin/vehicle-catalog/brands", signal)
      if (signal.aborted) return
      setBrands(data.brands || [])
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Marka yükleme hatası:", error)
    }
  }

  const fetchModels = async (brandId: number, query: string, signal: AbortSignal) => {
    try {
      const data = await loadCatalog<{ models?: CatalogOption[]; hasMore?: boolean }>(
        modelsUrl(brandId, query),
        signal,
      )
      if (signal.aborted) return
      setModels(data.models || [])
      setModelsHasMore(data.hasMore === true)
      setModelsSettled({ brandId, q: query.trim() })
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Model yükleme hatası:", error)
      // Hata sonrası alan sonsuza dek kilitli kalmasın.
      setModelsSettled({ brandId, q: query.trim() })
    }
  }

  const fetchTypes = async (modelId: number, signal: AbortSignal) => {
    setLoadingTypes(true)
    try {
      const data = await loadCatalog<{ types?: CatalogOption[] }>(
        `/api/admin/vehicle-catalog/types?modelId=${modelId}`,
        signal,
      )
      if (signal.aborted) return
      setTypes(data.types || [])
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Araç tipi yükleme hatası:", error)
    } finally {
      if (!signal.aborted) setLoadingTypes(false)
    }
  }

  const fetchTypeNames = async (signal: AbortSignal) => {
    if (selectedIds.length === 0) return
    try {
      const data = await loadCatalog<{ names?: Record<number, string> }>(
        `/api/admin/vehicle-catalog/types?ids=${selectedIds.join(",")}`,
        signal,
      )
      if (signal.aborted) return
      setTypeNames(data.names || {})
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Araç tipi adları yükleme hatası:", error)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    fetchBrands(controller.signal)
    fetchTypeNames(controller.signal)
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const brandId = selectedBrand?.id
  const modelId = selectedModel?.id

  useEffect(() => {
    if (brandId == null) return
    const controller = new AbortController()
    const timer = setTimeout(() => fetchModels(brandId, modelQuery, controller.signal), modelQuery.trim() ? MODEL_SEARCH_DEBOUNCE_MS : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [brandId, modelQuery])

  useEffect(() => {
    if (modelId == null) return
    const controller = new AbortController()
    fetchTypes(modelId, controller.signal)
    return () => {
      controller.abort()
      setLoadingTypes(false)
    }
  }, [modelId])

  // Sıfırlamalar seçimle aynı render'da yapılır: eski markanın modelleri bir
  // kare bile görünmez.
  const handleBrandChange = (next: CatalogOption | null) => {
    if (!shouldResetDependents(selectedBrand, next)) return
    setSelectedBrand(next)
    setSelectedModel(null)
    setSelectedType(null)
    setModels([])
    setTypes([])
    setModelQuery("")
    setModelsSettled(null)
    setModelsHasMore(false)
  }

  const handleModelChange = (next: CatalogOption | null) => {
    if (!shouldResetDependents(selectedModel, next)) return
    setSelectedModel(next)
    setModelQuery("")
    setSelectedType(null)
    setTypes([])
    setLoadingTypes(next != null)
  }

  // Tip seçilir seçilmez eklenir; marka ve model kalır, art arda eklenebilir.
  const handleTypeChange = (next: CatalogOption | null) => {
    if (next && !selectedIds.includes(next.id)) {
      onChange([...selectedIds, next.id])
      setTypeNames((names) => ({ ...names, [next.id]: next.name }))
    }
    setSelectedType(null)
  }

  const removeType = (typeId: number) => {
    onChange(selectedIds.filter((selectedId) => selectedId !== typeId))
    const newNames = { ...typeNames }
    delete newNames[typeId]
    setTypeNames(newNames)
  }

  const modelState = modelLoadState(brandId ?? null, modelQuery, modelsSettled)
  const loadingModels = modelState === "loading"

  return (
    <div className="space-y-3">
      <div role="group" aria-labelledby={labelledBy} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <CatalogCombobox
          items={brands}
          value={selectedBrand}
          onValueChange={handleBrandChange}
          placeholder="Marka ara veya seç"
          emptyText="Marka bulunamadı"
          ariaLabel="Marka"
          id={id}
          ref={ref}
          {...aria}
        />
        <CatalogCombobox
          items={models}
          value={selectedModel}
          onValueChange={handleModelChange}
          placeholder={modelPlaceholder(selectedBrand != null, loadingModels)}
          emptyText={modelState === "searching" ? "Aranıyor…" : "Model bulunamadı"}
          ariaLabel="Model"
          disabled={!selectedBrand || loadingModels}
          loading={loadingModels}
          searching={modelState === "searching"}
          onSearchChange={setModelQuery}
          footer={
            modelsHasMore ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                İlk 200 model gösteriliyor. Daraltmak için yazın.
              </p>
            ) : null
          }
        />
        <CatalogCombobox
          items={types}
          value={selectedType}
          onValueChange={handleTypeChange}
          placeholder={typePlaceholder(selectedModel != null, loadingTypes)}
          emptyText="Araç tipi bulunamadı"
          ariaLabel="Araç tipi"
          disabled={!selectedModel || loadingTypes}
          loading={loadingTypes}
        />
      </div>

      {selectedIds.length > 0 && (
        <div className="rounded-lg border border-border bg-muted p-3">
          <div className="mb-2 text-xs font-medium text-muted-foreground-strong">Seçilen araçlar ({selectedIds.length})</div>
          <ul className="space-y-1">
            {selectedIds.map((typeId) => {
              const name = typeNames[typeId] || `Araç tipi #${typeId}`
              return (
                <li key={typeId} className="flex items-center justify-between gap-2 rounded-md bg-card py-1 pl-3 pr-1 text-sm">
                  <span className="min-w-0 break-words">{name}</span>
                  <Button
                    type="button"
                    variant="destructive-ghost"
                    size="icon"
                    onClick={() => removeType(typeId)}
                    aria-label={`${name} kaldır`}
                  >
                    <X />
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
