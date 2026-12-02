"use client"

import { useEffect, useRef, useState } from "react"
import { AlertTriangle, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { PhotoSourceButtons } from "@/components/intake/photo-source-buttons"
import { compressImageForUpload } from "@/lib/image/compress-image"
import { partNameWithBrand } from "@/lib/ocr/part-box-result"
import type { PartBoxOcrResult, PartNumberSuggestion } from "@/lib/ocr/types"
import { LOW_CONFIDENCE_THRESHOLD } from "@/lib/ocr/types"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

type BoxOcr = Pick<PartBoxOcrResult, "partName" | "brand" | "partNumbers">

/**
 * Parça kutusu fotoğrafı + OCR önerileri (Parça ekle → Dışarıdan alındı → Detay,
 * #1148). Eskiden `purchase-form-sheet.tsx` içindeydi; ekleme akışı tek forma
 * taşınınca buraya çıkarıldı — davranış aynı: fotoğraf sıkıştırılıp seçilince
 * `/api/parts/ocr` kutuyu okur, öneriler çip olarak sunulur ve kullanıcı birini
 * seçince ilgili alan dolar. OCR hatası engel değildir (alanlar elle girilir).
 *
 * Fotoğrafın kendisi `onFileChange` ile üst forma verilir; yükleme gönderimde
 * (`file` alanı) yapılır.
 */
export function PartBoxCapture({
  onFileChange,
  onPickName,
  onPickNameWithBrand,
  onPickSku,
}: {
  onFileChange: (file: File | null) => void
  onPickName: (name: string) => void
  onPickNameWithBrand: (name: string, brand: string) => void
  onPickSku: (sku: string) => void
}) {
  // İki girdi (#1161): `capture` telefonda galeriyi atlayıp kamerayı açar;
  // galeriden seçim capture'sız ikinci girdiden yapılır.
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrResult, setOcrResult] = useState<BoxOcr | null>(null)
  const [ocrError, setOcrError] = useState<string | null>(null)

  // Önizleme nesne adresi bileşen sökülünce serbest bırakılır.
  const previewRef = useRef<string | null>(null)
  useEffect(() => {
    previewRef.current = previewUrl
  }, [previewUrl])
  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current)
    },
    [],
  )

  async function runOcr(file: File) {
    setOcrLoading(true)
    setOcrError(null)
    try {
      const fd = new FormData()
      fd.set("image", file)
      const res = await branchFetch("/api/parts/ocr", { method: "POST", body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setOcrError(data?.error || "Kutu okunamadı, alanları elle girebilirsiniz.")
        return
      }
      setOcrResult({
        partName: data.result.partName,
        brand: data.result.brand,
        partNumbers: data.result.partNumbers ?? [],
      })
    } catch (err) {
      setOcrError(branchFetchErrorMessage(err, "Kutu okunamadı, alanları elle girebilirsiniz."))
    } finally {
      setOcrLoading(false)
    }
  }

  async function onPickFile(file: File | null) {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setOcrResult(null)
    setOcrError(null)
    if (!file) {
      onFileChange(null)
      setPreviewUrl(null)
      return
    }
    const prepared = await compressImageForUpload(file)
    if (!prepared.ok) {
      toast.error(prepared.error)
      onFileChange(null)
      setPreviewUrl(null)
      return
    }
    onFileChange(prepared.file)
    setPreviewUrl(URL.createObjectURL(prepared.file))
    void runOcr(prepared.file)
  }

  return (
    <div className="space-y-2">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        aria-label="Parça kutusu fotoğrafı çek"
        onChange={(e) => {
          void onPickFile(e.target.files?.[0] ?? null)
          e.target.value = ""
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-label="Parça kutusu fotoğrafı seç"
        onChange={(e) => {
          void onPickFile(e.target.files?.[0] ?? null)
          e.target.value = ""
        }}
      />
      {previewUrl ? (
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Parça kutusu"
            className="max-h-40 w-full rounded-md border border-border bg-muted object-contain"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2 touch-manipulation"
            onClick={() => onPickFile(null)}
          >
            <Trash2 className="size-3.5" />
            Kaldır
          </Button>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Parça kutusu fotoğrafı</p>
          <PhotoSourceButtons
            onCamera={() => cameraInputRef.current?.click()}
            onFiles={() => galleryInputRef.current?.click()}
          />
        </div>
      )}

      {ocrLoading && (
        <div className="flex items-center justify-center rounded-md border border-dashed border-border bg-muted/40 py-6">
          <BrandSpinner size={36} label="Kutu okunuyor…" />
        </div>
      )}

      {ocrError && !ocrLoading && (
        <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {ocrError}
        </p>
      )}

      {ocrResult && !ocrLoading && (
        <div className="space-y-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2.5">
          <p className="text-xs font-medium text-primary-strong">Kutudan okunan öneriler</p>

          {ocrResult.partName.value && (
            <div className="space-y-1">
              <span className="text-[11px] text-muted-foreground-strong">Parça adı</span>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onPickName(ocrResult.partName.value)}
                  className="touch-manipulation"
                >
                  {ocrResult.partName.value}
                </Button>
                {ocrResult.brand.value && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onPickNameWithBrand(ocrResult.partName.value, ocrResult.brand.value)}
                    className="touch-manipulation"
                  >
                    {partNameWithBrand(ocrResult.partName.value, ocrResult.brand.value)}
                  </Button>
                )}
              </div>
            </div>
          )}

          {ocrResult.partNumbers.length > 0 && (
            <div className="space-y-1">
              <span className="text-[11px] text-muted-foreground-strong">Stok kodu (birini seçin)</span>
              <div className="flex flex-wrap gap-1.5">
                {ocrResult.partNumbers.map((pn: PartNumberSuggestion) => {
                  const low = pn.confidence != null && pn.confidence < LOW_CONFIDENCE_THRESHOLD
                  return (
                    <Button
                      key={pn.value}
                      type="button"
                      variant={low ? "warning-tint" : "outline"}
                      size="sm"
                      onClick={() => onPickSku(pn.value)}
                      className="touch-manipulation"
                    >
                      {low ? (
                        <>
                          <AlertTriangle aria-hidden="true" />
                          <span className="sr-only">düşük güven</span>
                        </>
                      ) : null}
                      <span className={low ? "text-muted-foreground-strong" : "text-muted-foreground"}>{pn.label}</span>
                      <span className="text-border">·</span>
                      {pn.value}
                    </Button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
