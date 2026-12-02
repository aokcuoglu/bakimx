"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Camera, Plus, Upload } from "lucide-react"
import { toast } from "sonner"

import { BottomSheet } from "@/components/shared/bottom-sheet"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { PhotoSourceButtons } from "@/components/intake/photo-source-buttons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PHOTO_PHASES, PHOTO_TYPES, type PhotoPhaseKey, type PhotoTypeKey } from "@/lib/constants"
import {
  buildPhotoFormData,
  missingRequiredPhotoTypes,
  suggestPhotoPhase,
} from "@/lib/technician/photo-upload"
import { compressImageForUpload } from "@/lib/image/compress-image"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

/**
 * Teknisyen ekranında fotoğraf ekleme — iş emri ekranındaki akışın mobil
 * karşılığı. Aynı sunucu yolunu (`/api/intakes/photos` → addPhotoAction)
 * kullanır: atölye izolasyonu, denetim kaydı ve zaman çizelgesi olayı orada
 * üretilir, burada yeni bir yazma yolu açılmaz.
 */
export function TechnicianPhotoUpload({
  intakeFormId,
  orderStatus,
  existingPhotoTypes,
  open: openProp,
  onOpenChange,
  hideTrigger = false,
}: {
  intakeFormId: string
  orderStatus: string
  /** İş emrinde hâlihazırda bulunan fotoğrafların türleri (eksik rozetleri için). */
  existingPhotoTypes: string[]
  /** Verilirse sayfa dışarıdan yönetilir (iş ekranı kutucuğu). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Yerleşik "Fotoğraf Ekle" tuşu ve eksik rozetleri çizilmez. */
  hideTrigger?: boolean
}) {
  const router = useRouter()
  const defaultPhase = suggestPhotoPhase(orderStatus)

  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  function setOpen(next: boolean) {
    setOwnOpen(next)
    onOpenChange?.(next)
  }
  const [type, setType] = useState<string>("")
  const [phase, setPhase] = useState<string>(defaultPhase)
  const [note, setNote] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // İki girdi (#1165): `capture` telefonda galeriyi atlayıp kamerayı açar;
  // galeriden seçim capture'sız ikinci girdiden yapılır.
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)

  const missing = missingRequiredPhotoTypes(existingPhotoTypes)

  function resetForm() {
    setType("")
    setPhase(defaultPhase)
    setNote("")
    onPickFile(null)
    setError(null)
  }

  async function onPickFile(next: File | null) {
    if (!next) {
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      setFile(null)
      return
    }

    const prepared = await compressImageForUpload(next)
    if (!prepared.ok) {
      toast.error(prepared.error)
      return
    }

    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return URL.createObjectURL(prepared.file)
    })
    setFile(prepared.file)
  }

  function openWith(preselectedType?: PhotoTypeKey) {
    setError(null)
    if (preselectedType) setType(preselectedType)
    setOpen(true)
  }

  async function handleSubmit() {
    if (!type) {
      setError("Fotoğraf türü seçiniz")
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const res = await branchFetch("/api/intakes/photos", {
        method: "POST",
        body: buildPhotoFormData({ intakeFormId, type, phase, note, file }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) {
        setError(data?.error || "Fotoğraf eklenemedi")
        return
      }
      const label = PHOTO_TYPES[type as PhotoTypeKey]?.label ?? type
      resetForm()
      setOpen(false)
      toast.success(`${label} fotoğrafı eklendi`)
      router.refresh()
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Bağlantı hatası, lütfen tekrar deneyin"))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className={hideTrigger ? undefined : "mt-3 space-y-2"}>
      {!hideTrigger && missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Eksik:</span>
          {missing.map((key) => (
            <Button
              key={key}
              type="button"
              variant="destructive"
              size="xs"
              onClick={() => openWith(key)}
              className="touch-manipulation"
            >
              <Camera className="size-3" />
              {PHOTO_TYPES[key].label}
            </Button>
          ))}
        </div>
      )}

      {!hideTrigger && (
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => openWith()}
          className="w-full touch-manipulation"
        >
          <Plus className="size-4" />
          Fotoğraf Ekle
        </Button>
      )}

      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) resetForm()
        }}
        title="Fotoğraf Ekle"
        description="Çektiğiniz fotoğrafı bu araç kabulünün kanıtlarına ekleyin."
        footer={
          <div className="flex gap-2">
            <Button variant="foreground"
              type="button"
              size="lg"
              className="flex-1 touch-manipulation"
              disabled={submitting || !type}
              onClick={handleSubmit}
            >
              {submitting ? <BrandSpinner size={16} className="!flex-row !gap-0" /> : <Upload className="size-4" />}
              {submitting ? "Yükleniyor…" : file ? "Yükle ve Kaydet" : "Kayıt Ekle"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="touch-manipulation"
              disabled={submitting}
              onClick={() => {
                setOpen(false)
                resetForm()
              }}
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

          <div className="space-y-1.5">
            <Label htmlFor="technician-photo-type">Fotoğraf Türü *</Label>
            <Select value={type} onValueChange={(v) => setType(v)}>
              <SelectTrigger id="technician-photo-type" className="w-full">
                <SelectValue placeholder="Seçiniz..." />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PHOTO_TYPES) as PhotoTypeKey[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {PHOTO_TYPES[key].label} {PHOTO_TYPES[key].required ? "(Zorunlu)" : "(Opsiyonel)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="technician-photo-phase">Aşama</Label>
            <Select value={phase} onValueChange={(v) => setPhase(v)}>
              <SelectTrigger id="technician-photo-phase" className="w-full">
                <SelectValue placeholder="Aşama seçin" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PHOTO_PHASES) as PhotoPhaseKey[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {PHOTO_PHASES[key].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Fotoğraf Çek / Yükle</Label>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="hidden"
              aria-label="Fotoğraf çek"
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
              aria-label="Fotoğraf seç"
              onChange={(e) => {
                void onPickFile(e.target.files?.[0] ?? null)
                e.target.value = ""
              }}
            />
            {previewUrl ? (
              <div className="space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Seçilen fotoğraf önizlemesi"
                  className="w-full max-h-48 object-contain rounded-lg border border-border bg-muted"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="touch-manipulation"
                  onClick={() => onPickFile(null)}
                >
                  Kaldır
                </Button>
              </div>
            ) : (
              <PhotoSourceButtons
                onCamera={() => cameraInputRef.current?.click()}
                onFiles={() => galleryInputRef.current?.click()}
              />
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="technician-photo-note">Not</Label>
            <Input
              id="technician-photo-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Fotoğraf açıklaması..."
            />
          </div>
        </div>
      </BottomSheet>
    </div>
  )
}
