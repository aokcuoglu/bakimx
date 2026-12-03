/* eslint-disable react-hooks/set-state-in-effect */
"use client"

import { useState, useEffect, useRef, useId } from "react"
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
import { z } from "zod"
import { readJsonObject } from "@/lib/http/json-response"
import { partSearchIncludes, trIncludes } from "@/lib/tr-search"
import { MODEL_SEARCH_DEBOUNCE_MS, modelHintText } from "@/lib/catalog/model-search"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { MODEL_SEARCH_MAX_LIMIT, MODEL_SEARCH_MAX_QUERY } from "@/lib/validations/vehicle-catalog"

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

/** Marka süzgeci: Türkçe I ve aksan duyarsız, ayraç yok sayar; sunucu model aramasıyla aynı kural (#1124, #1308). */
export function filterCatalogOption(item: CatalogOption, query: string): boolean {
  return partSearchIncludes(item.name, query)
}

/** Tip süzgeci: ayraç yok sayılmaz — "1.6" `1.2 TCe (DZ16…)` ile eşleşmemeli. */
export function filterTypeOption(item: CatalogOption, query: string): boolean {
  return trIncludes(item.name, query)
}

export const MODEL_LOAD_ERROR_TEXT = "Modeller yüklenemedi. Tekrar deneyin."

/** Ekran okuyucu durum metni (canlı bölge). */
export function modelStatusText(
  state: "idle" | "loading" | "searching" | "ready",
  error: boolean,
  count: number,
  hint: string | null,
): string {
  // Hata görünür <p role="alert"> ile duyurulur; ikinci kanal çift okuma olurdu.
  if (error) return ""
  if (state === "searching" || state === "loading") return "Aranıyor…"
  if (state === "ready") return [`${count} model bulundu`, hint].filter(Boolean).join(". ")
  return ""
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

const catalogOptionSchema = z.object({ id: z.number(), name: z.string() })
const modelsResponseSchema = z.object({ models: z.array(catalogOptionSchema), hasMore: z.unknown().optional() })
const brandsResponseSchema = z.object({ brands: z.array(catalogOptionSchema).optional() })
const typesResponseSchema = z.object({ types: z.array(catalogOptionSchema).optional() })
const namesResponseSchema = z.object({ names: z.record(z.string(), z.string()).optional() })

/** Model yanıtı: ok değil, JSON değil ya da beklenen şekilde değilse hata sayılır (boş liste sanılmaz). */
export async function parseModelsResponse(res: Response): Promise<{ models: CatalogOption[]; hasMore: boolean }> {
  if (!res.ok) throw new Error(`Araç kataloğu isteği başarısız (${res.status})`)
  const data = await readJsonObject(res, modelsResponseSchema)
  return { models: data.models, hasMore: data.hasMore === true }
}

/** Model açılır listesinin boş metni: hata ayrıca satır içi uyarıda duyurulur, burada nötr kalır. */
export function modelEmptyText(state: "idle" | "loading" | "searching" | "ready", failed: boolean): string {
  if (state === "searching" || state === "loading") return "Aranıyor…"
  return failed ? "" : "Model bulunamadı"
}

/** Satır kaldırılınca odak: aynı sıradaki (bir sonraki) satır, yoksa öncekine, o da yoksa null. */
export function nextFocusAfterRemove(ids: number[], removedId: number): number | null {
  const index = ids.indexOf(removedId)
  if (index === -1) return null
  const rest = ids.filter((id) => id !== removedId)
  return rest[index] ?? rest[index - 1] ?? null
}

/** Satır etiketi: ad, yoksa yükleme sürerken "Yükleniyor…", bittiyse kimlikli yedek. */
export function typeRowLabel(
  id: number,
  names: Record<number, string>,
  types: CatalogOption[],
  settled: boolean,
): string {
  const name = names[id] ?? types.find((t) => t.id === id)?.name
  if (name) return name
  return settled ? `Araç tipi #${id}` : "Yükleniyor…"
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
  filter = filterCatalogOption,
  statusText,
  clearOnSelect,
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
  filter?: (item: CatalogOption, query: string) => boolean
  /** Görünmez canlı bölgede duyurulur. */
  statusText?: string
  /** Seçim anında giriş kutusu boşalır; seçilen etiket bir an bile görünmez (tip alanı). */
  clearOnSelect?: boolean
  id?: string
  ref?: React.Ref<HTMLInputElement>
  "aria-invalid"?: boolean
  "aria-describedby"?: string
}) {
  const [text, setText] = useState("")
  return (
    <Combobox
      items={items}
      value={value}
      onValueChange={onValueChange}
      itemToStringLabel={(o: CatalogOption) => o.name}
      isItemEqualToValue={(a: CatalogOption, b: CatalogOption) => a.id === b.id}
      // Sunucu araması: Base UI süzülmüş listeyi önbelleğe alıp geç gelen öğeleri göstermez, filter={null} şart.
      filter={onSearchChange ? null : filter}
      {...(clearOnSelect ? { inputValue: text } : {})}
      onInputValueChange={
        onSearchChange
          ? (value, details) => onSearchChange(modelQueryForInputChange(value, details.reason))
          : clearOnSelect
            ? (value, details) => setText(modelQueryForInputChange(value, details.reason))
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
      {statusText !== undefined && (
        <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {statusText}
        </span>
      )}
      <ComboboxContent>
        {/* Boş metin yoksa (model yükleme hatası) boş şerit çizilmez; hata satır içi alert'te. */}
        {emptyText ? <ComboboxEmpty>{emptyText}</ComboboxEmpty> : null}
        <ComboboxList>
          {(o: CatalogOption) => (
            <ComboboxItem key={o.id} value={o}>
              {o.name}
            </ComboboxItem>
          )}
        </ComboboxList>
        {footer && items.length > 0 ? footer : null}
      </ComboboxContent>
    </Combobox>
  )
}

/** Tek kimlik: aynı kesintide paralel yüklemeler tek toast gösterir. */
const CATALOG_LOAD_ERROR_TOAST_ID = "vehicle-catalog-load-error"

export async function readCatalogResponse<T>(res: Response, schema: z.ZodType<T>, url: string): Promise<T> {
  if (!res.ok) throw new Error(`Araç kataloğu isteği başarısız (${res.status}): ${url}`)
  return readJsonObject(res, schema)
}

async function loadCatalog<T>(url: string, signal: AbortSignal, schema: z.ZodType<T>): Promise<T> {
  return readCatalogResponse(await fetch(url, { signal }), schema, url)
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
  const [modelsError, setModelsError] = useState(false)
  const [modelsHasMore, setModelsHasMore] = useState(false)
  const [loadingTypes, setLoadingTypes] = useState(false)
  const [namesSettled, setNamesSettled] = useState(selectedIds.length === 0)
  const modelErrorId = useId()
  const groupRef = useRef<HTMLDivElement>(null)
  const rowButtons = useRef(new Map<number, HTMLButtonElement>())
  const pendingFocus = useRef<{ id: number | null; keyboard: boolean } | null>(null)

  // Declare fetch functions before useEffect to avoid "accessed before declaration" errors.
  // Admin route'ları (#1295): marka/model/tip küresel referans verisidir; atölye
  // route'ları iç personele 403 döner. Admin route'u branch_closed dönmez, bu
  // yüzden düz fetch (branchFetch'in "/" kurtarması admin için yanlış olurdu).
  // Her effect kendi AbortController'ını taşır: iptal edilen (eski seçim,
  // unmount) yükleme sessizce biter ve state'e yazmaz.
  const fetchBrands = async (signal: AbortSignal) => {
    try {
      const data = await loadCatalog("/api/admin/vehicle-catalog/brands", signal, brandsResponseSchema)
      if (signal.aborted) return
      setBrands(data.brands || [])
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Marka yükleme hatası:", error)
    }
  }

  const fetchModels = async (brandId: number, query: string, signal: AbortSignal) => {
    try {
      const res = await fetch(modelsUrl(brandId, query), { signal })
      const data = await parseModelsResponse(res)
      if (signal.aborted) return
      setModels(data.models)
      setModelsError(false)
      setModelsHasMore(data.hasMore)
      setModelsSettled({ brandId, q: query.trim() })
    } catch (error) {
      if (signal.aborted) return
      // Hata modelsError ile boş durumda gösterilir; toast ikinci bir bildirim olurdu.
      console.error("Model yükleme hatası:", error)
      setModels([])
      setModelsHasMore(false)
      setModelsError(true)
      // Hata sonrası alan sonsuza dek kilitli kalmasın.
      setModelsSettled({ brandId, q: query.trim() })
    }
  }

  const fetchTypes = async (modelId: number, signal: AbortSignal) => {
    setLoadingTypes(true)
    try {
      const data = await loadCatalog(
        `/api/admin/vehicle-catalog/types?modelId=${modelId}`,
        signal,
        typesResponseSchema,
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
      const data = await loadCatalog(
        `/api/admin/vehicle-catalog/types?ids=${selectedIds.join(",")}`,
        signal,
        namesResponseSchema,
      )
      if (signal.aborted) return
      setTypeNames((prev) => ({ ...prev, ...(data.names || {}) }))
      setNamesSettled(true)
    } catch (error) {
      if (signal.aborted) return
      setNamesSettled(true)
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

  const debouncedModelQuery = useDebouncedValue(modelQuery, modelQuery.trim() ? MODEL_SEARCH_DEBOUNCE_MS : 0)
  const brandId = selectedBrand?.id
  const modelId = selectedModel?.id

  useEffect(() => {
    if (brandId == null) return
    const controller = new AbortController()
    fetchModels(brandId, debouncedModelQuery, controller.signal)
    return () => controller.abort()
  }, [brandId, debouncedModelQuery])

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
    setModelsError(false)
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

  const removeType = (typeId: number, keyboard: boolean) => {
    pendingFocus.current = { id: nextFocusAfterRemove(selectedIds, typeId), keyboard }
    onChange(selectedIds.filter((selectedId) => selectedId !== typeId))
    const newNames = { ...typeNames }
    delete newNames[typeId]
    setTypeNames(newNames)
  }

  // Kaldırılan satırın düğmesi DOM'dan gider; odak sıradaki satıra ya da (klavyede) alana taşınır.
  useEffect(() => {
    const pending = pendingFocus.current
    if (!pending) return
    pendingFocus.current = null
    if (pending.id != null) {
      rowButtons.current.get(pending.id)?.focus()
    } else if (pending.keyboard) {
      const inputs = groupRef.current?.querySelectorAll<HTMLInputElement>("input:not(:disabled)")
      inputs?.[inputs.length - 1]?.focus()
    }
  }, [selectedIds])

  const modelState = modelLoadState(brandId ?? null, modelQuery, modelsSettled)
  const loadingModels = modelState === "loading"
  const modelHint = modelHintText(modelsHasMore, models.length, MODEL_SEARCH_MAX_LIMIT)

  return (
    <div className="space-y-3">
      <div ref={groupRef} role="group" aria-labelledby={labelledBy} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
        <div className="space-y-1">
          <CatalogCombobox
            items={models}
            value={selectedModel}
            onValueChange={handleModelChange}
            placeholder={modelPlaceholder(selectedBrand != null, loadingModels)}
            emptyText={modelEmptyText(modelState, modelsError)}
            statusText={modelStatusText(modelState, modelsError, models.length, modelHint)}
            ariaLabel="Model"
            disabled={!selectedBrand || loadingModels}
            loading={loadingModels}
            searching={modelState === "searching"}
            onSearchChange={setModelQuery}
            aria-invalid={modelsError || undefined}
            aria-describedby={modelsError ? modelErrorId : undefined}
            footer={
              modelHint ? <p className="px-3 py-2 text-sm text-muted-foreground">{modelHint}</p> : null
            }
          />
          {modelsError && (
            <p id={modelErrorId} role="alert" className="text-sm text-destructive-strong">
              {MODEL_LOAD_ERROR_TEXT}
            </p>
          )}
        </div>
        <CatalogCombobox
          clearOnSelect
          items={types}
          value={selectedType}
          onValueChange={handleTypeChange}
          placeholder={typePlaceholder(selectedModel != null, loadingTypes)}
          emptyText="Araç tipi bulunamadı"
          filter={filterTypeOption}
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
              const name = typeRowLabel(typeId, typeNames, types, namesSettled)
              return (
                <li key={typeId} className="flex items-center justify-between gap-2 rounded-md bg-card py-1 pl-3 pr-1 text-sm">
                  <span className="min-w-0 break-words">{name}</span>
                  <Button
                    type="button"
                    variant="destructive-ghost"
                    size="icon"
                    ref={(node) => {
                      if (node) rowButtons.current.set(typeId, node)
                      else rowButtons.current.delete(typeId)
                    }}
                    onClick={(event) => removeType(typeId, event.detail === 0)}
                    aria-label={namesSettled || typeNames[typeId] ? `${name} kaldır` : "Araç tipi kaldır"}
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
