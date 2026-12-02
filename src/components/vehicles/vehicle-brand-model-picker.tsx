"use client"

import { useEffect, useRef, useState } from "react"
import { Label } from "@/components/ui/label"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { trEquals, trIncludes } from "@/lib/tr-search"
import { branchFetch } from "@/lib/branches/branch-closed-fetch"
import { MODEL_SEARCH_DEBOUNCE_MS, WORKSHOP_MODEL_LIMIT } from "@/lib/catalog/model-search"
import { modelHintText } from "@/components/catalog/vehicle-type-selector"
import { useDebouncedValue } from "@/hooks/use-debounced-value"

type Brand = { id: number; name: string }
type Model = { id: number; name: string }

export function VehicleBrandModelPicker({
  brand,
  model,
  onBrandChange,
  onModelChange,
  disabled,
  required,
  modelOptional = false,
}: {
  brand: string
  model: string
  onBrandChange: (name: string) => void
  onModelChange: (name: string) => void
  disabled?: boolean
  required?: boolean
  /** Marka zorunluyken model sonra tamamlanabilir (kabul plaka ekranı, #1117). */
  modelOptional?: boolean
}) {
  const [brands, setBrands] = useState<Brand[]>([])
  const [models, setModels] = useState<Model[]>([])
  const [brandId, setBrandId] = useState<number | null>(null)
  const [loadingModels, setLoadingModels] = useState(false)
  const [modelsHasMore, setModelsHasMore] = useState(false)
  const [modelQuery, setModelQuery] = useState("")
  const didPrefill = useRef(false)
  const q = modelQuery.trim()
  const debouncedQuery = useDebouncedValue(q, q ? MODEL_SEARCH_DEBOUNCE_MS : 0)

  // Load brands once.
  useEffect(() => {
    let active = true
    branchFetch("/api/vehicle-catalog/brands")
      .then((r) => r.json())
      .then((d) => { if (active) setBrands(Array.isArray(d?.brands) ? d.brands : []) })
      .catch(() => { if (active) setBrands([]) })
    return () => { active = false }
  }, [])

  // Resolve a brand name to its catalog id, then load that brand's models.
  function selectBrandId(name: string) {
    const hit = brands.find((b) => trEquals(b.name, name))
    setBrandId(hit ? hit.id : null)
    if (!hit || hit.id !== brandId) { setModels([]); setModelsHasMore(false) }
    if (hit && hit.id !== brandId) setModelQuery("")
    return hit?.id ?? null
  }

  // On edit prefill: once brands are loaded, if an initial brand matches, load its models.
  useEffect(() => {
    if (didPrefill.current || brands.length === 0) return
    didPrefill.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (brand.trim()) selectBrandId(brand)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brands])

  // Keep brandId in sync when the brand prop changes externally (OCR fill,
  // VIN resolver) — otherwise the model list stays stale for the new brand.
  useEffect(() => {
    if (brands.length === 0) return
    const current = brandId != null ? brands.find((b) => b.id === brandId) : null
    if (!current || !trEquals(current.name, brand)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      selectBrandId(brand)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brand, brands])

  // Fetch the brand's models, filtered server-side by the typed query so that
  // high-volume brands (>100 models) are reachable via search, not just the first
  // alphabetical page the server returns. The brand-triggered load (empty query)
  // fires immediately so the list is ready the moment the field is opened; typed
  // searches stay debounced.
  useEffect(() => {
    if (brandId == null) return
    let active = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoadingModels(true)
    branchFetch(`/api/vehicle-catalog/models?brandId=${brandId}${debouncedQuery ? `&q=${encodeURIComponent(debouncedQuery)}` : ""}`)
      .then((r) => r.json())
      .then((d) => { if (active) { setModels(Array.isArray(d?.models) ? d.models : []); setModelsHasMore(d?.hasMore === true) } })
      .catch(() => { if (active) { setModels([]); setModelsHasMore(false) } })
      .finally(() => { if (active) setLoadingModels(false) })
    return () => { active = false }
  }, [brandId, debouncedQuery])

  const modelHint = modelHintText(modelsHasMore, models.length, WORKSHOP_MODEL_LIMIT)
  const modelDisabled = disabled || brand.trim().length === 0

  return (
    <>
      <div className="min-w-0 space-y-1">
        <Label>Marka {required && "*"}</Label>
        <Combobox
          items={brands}
          // Türkçe I tuzağı: tr-lower "FIAT" = "fıat", "fia" ile eşleşmez (#1124).
          filter={(item: Brand, query: string) => trIncludes(item.name, query)}
          itemToStringLabel={(b: Brand) => b.name}
          itemToStringValue={(b: Brand) => b.name}
          inputValue={brand}
          onInputValueChange={(v: string) => { onBrandChange(v); selectBrandId(v) }}
          onValueChange={(b: Brand | null) => {
            if (!b) return
            onBrandChange(b.name)
            // Tam ad yazılınca brandId yazarken çözülmüş olur; aynı markayı
            // listeden seçmek modelleri silerse yükleme efekti (brandId,
            // modelQuery) yeniden koşmaz ve liste boş kalır (#1124).
            if (b.id !== brandId) setModels([])
            setBrandId(b.id)
            setModelQuery("")
            onModelChange("")
          }}
          disabled={disabled}
        >
          <ComboboxInput placeholder="Marka seçin veya yazın" disabled={disabled} />
          <ComboboxContent>
            <ComboboxEmpty className="py-2 text-sm text-muted-foreground">
              Listede yok — yazdığınız değer kullanılacak
            </ComboboxEmpty>
            <ComboboxList>
              {(b: Brand) => (
                <ComboboxItem key={b.id} value={b}>{b.name}</ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>

      <div className="min-w-0 space-y-1">
        <Label>Model {required && !modelOptional && "*"}</Label>
        <Combobox
          items={models}
          // Filtering is done server-side (see the fetch effect). Internal
          // filtering is disabled with filter={null} so the list reflects the
          // async `models` as-is and reactively — otherwise Base UI memoizes the
          // filtered result on the query string and never re-shows options when
          // `models` arrive after the popup opened (forcing the user to type).
          filter={null}
          itemToStringLabel={(m: Model) => m.name}
          itemToStringValue={(m: Model) => m.name}
          inputValue={model}
          onInputValueChange={(v: string) => { onModelChange(v); setModelQuery(v) }}
          onValueChange={(m: Model | null) => { if (m) onModelChange(m.name) }}
          disabled={modelDisabled}
        >
          <ComboboxInput
            placeholder={brand.trim().length === 0 ? "Önce marka girin" : loadingModels ? "Yükleniyor…" : "Model seçin veya yazın"}
            disabled={modelDisabled}
          />
          <ComboboxContent>
            <ComboboxEmpty className="py-2 text-sm text-muted-foreground">
              Listede yok — yazdığınız değer kullanılacak
            </ComboboxEmpty>
            <ComboboxList>
              {(m: Model) => (
                <ComboboxItem key={m.id} value={m}>{m.name}</ComboboxItem>
              )}
            </ComboboxList>
            {modelHint ? <p className="px-3 py-2 text-sm text-muted-foreground">{modelHint}</p> : null}
          </ComboboxContent>
        </Combobox>
      </div>
    </>
  )
}
