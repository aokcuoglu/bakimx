/* eslint-disable react-hooks/set-state-in-effect */
"use client"

import { useState, useEffect } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"

interface VehicleBrand {
  id: number
  name: string
}

interface VehicleModel {
  id: number
  name: string
}

interface VehicleType {
  id: number
  name: string
}

interface VehicleTypeSelectorProps {
  selectedIds: number[]
  onChange: (ids: number[]) => void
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

export function VehicleTypeSelector({ selectedIds, onChange }: VehicleTypeSelectorProps) {
  const [brands, setBrands] = useState<VehicleBrand[]>([])
  const [models, setModels] = useState<VehicleModel[]>([])
  const [types, setTypes] = useState<VehicleType[]>([])
  const [selectedBrand, setSelectedBrand] = useState<string>("")
  const [selectedModel, setSelectedModel] = useState<string>("")
  const [selectedType, setSelectedType] = useState<string>("")
  const [typeNames, setTypeNames] = useState<Record<number, string>>({})
  const [loadingModels, setLoadingModels] = useState(false)
  const [loadingTypes, setLoadingTypes] = useState(false)
  const loading = loadingModels || loadingTypes

  // Declare fetch functions before useEffect to avoid "accessed before declaration" errors.
  // Admin route'ları (#1295): marka/model/tip küresel referans verisidir; atölye
  // route'ları iç personele 403 döner. Admin route'u branch_closed dönmez, bu
  // yüzden düz fetch (branchFetch'in "/" kurtarması admin için yanlış olurdu).
  // Her effect kendi AbortController'ını taşır: iptal edilen (eski seçim,
  // unmount) yükleme sessizce biter ve state'e yazmaz.
  const fetchBrands = async (signal: AbortSignal) => {
    try {
      const data = await loadCatalog<{ brands?: VehicleBrand[] }>("/api/admin/vehicle-catalog/brands", signal)
      if (signal.aborted) return
      setBrands(data.brands || [])
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Marka yükleme hatası:", error)
    }
  }

  const fetchModels = async (brandId: number, signal: AbortSignal) => {
    setLoadingModels(true)
    try {
      const data = await loadCatalog<{ models?: VehicleModel[] }>(
        `/api/admin/vehicle-catalog/models?brandId=${brandId}`,
        signal,
      )
      if (signal.aborted) return
      setModels(data.models || [])
    } catch (error) {
      if (signal.aborted) return
      reportLoadError("Model yükleme hatası:", error)
    } finally {
      // İptalde bayrağı effect temizliği indirir; yeni yükleme kendi bayrağını kaldırmış olabilir.
      if (!signal.aborted) setLoadingModels(false)
    }
  }

  const fetchTypes = async (modelId: number, signal: AbortSignal) => {
    setLoadingTypes(true)
    try {
      const data = await loadCatalog<{ types?: VehicleType[] }>(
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

  useEffect(() => {
    const controller = new AbortController()
    if (selectedBrand) {
      fetchModels(Number(selectedBrand), controller.signal)
      setSelectedModel("")
      setTypes([])
    } else {
      setModels([])
      setTypes([])
    }
    return () => {
      controller.abort()
      setLoadingModels(false)
    }
  }, [selectedBrand])

  useEffect(() => {
    const controller = new AbortController()
    if (selectedModel) {
      fetchTypes(Number(selectedModel), controller.signal)
      setSelectedType("")
    } else {
      setTypes([])
    }
    return () => {
      controller.abort()
      setLoadingTypes(false)
    }
  }, [selectedModel])

  const addType = () => {
    if (!selectedType) return
    const typeId = Number(selectedType)
    if (!selectedIds.includes(typeId)) {
      const newIds = [...selectedIds, typeId]
      onChange(newIds)
      const typeName = types.find((t) => t.id === typeId)?.name || `Araç tipi #${typeId}`
      setTypeNames({ ...typeNames, [typeId]: typeName })
    }
    setSelectedType("")
  }

  const removeType = (typeId: number) => {
    onChange(selectedIds.filter((id) => id !== typeId))
    const newNames = { ...typeNames }
    delete newNames[typeId]
    setTypeNames(newNames)
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Select value={selectedBrand || ""} onValueChange={(v) => setSelectedBrand(v || "")}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Marka seçin" />
          </SelectTrigger>
          <SelectContent>
            {brands.map((b) => (
              <SelectItem key={b.id} value={String(b.id)}>
                {b.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={selectedModel || ""} onValueChange={(v) => setSelectedModel(v || "")} disabled={!selectedBrand || loading}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Model seçin" />
          </SelectTrigger>
          <SelectContent>
            {models.map((m) => (
              <SelectItem key={m.id} value={String(m.id)}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={selectedType || ""} onValueChange={(v) => setSelectedType(v || "")} disabled={!selectedModel || loading}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Araç tipi seçin" />
          </SelectTrigger>
          <SelectContent>
            {types.map((t) => (
              <SelectItem key={t.id} value={String(t.id)}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Button type="button" onClick={addType} disabled={!selectedType} variant="outline" className="w-full">
        Araç tipi ekle
      </Button>

      {selectedIds.length > 0 && (
        <div className="rounded-lg border border-border/50 bg-muted/30 p-3">
          <div className="mb-2 text-xs font-medium text-muted-foreground">Seçilen araçlar ({selectedIds.length}):</div>
          <div className="flex flex-wrap gap-2">
            {selectedIds.map((typeId) => (
              <Badge key={typeId} variant="secondary" className="gap-1">
                {typeNames[typeId] || `Araç tipi #${typeId}`}
                <Button
                  type="button"
                  variant="destructive-ghost"
                  size="icon-xs"
                  onClick={() => removeType(typeId)}
                  className="ml-1"
                  aria-label="Kaldır"
                >
                  <X className="size-3" />
                </Button>
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
