"use client"

import { useState } from "react"
import { Camera, Car, Loader2, RotateCcw, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PhotoLightbox } from "@/components/shared/photo-lightbox"

/**
 * Kabul oluşunca "Ön" fotoğrafı olarak yüklenecek araç karesi. Kabul kaydı
 * henüz yokken çekildiği için bellekte tutulur; `requestId` yüklemeyi
 * idempotent yapar (aynı kare iki kez kaydedilmez).
 */
export type PendingVehiclePhoto = {
  file: File
  previewUrl: string
  requestId: string
  /** "scan": plaka ekranında çekilen kare, "manual": araç bilgileri kartından çekilen. */
  source: "scan" | "manual"
}

export function createPendingVehiclePhoto(file: File, source: PendingVehiclePhoto["source"]): PendingVehiclePhoto {
  return { file, previewUrl: URL.createObjectURL(file), requestId: crypto.randomUUID(), source }
}

/**
 * Araç bilgileri ekranındaki fotoğraf kartı. Fotoğraf zorunlu değildir (#1117):
 * çekilmediyse kartın içinde sarı bir uyarı görünür, kabul yine açılır. Plaka ekranında çekilen
 * kare de burada küçük resim olarak görünür; dokununca büyür, beğenilmezse
 * "Tekrar çek" ile değiştirilir. Plaka elle girildiyse kart boş başlar. "Kamera" plaka ekranındaki
 * tarayıcının AYNISINI açar (`PlateScanner`: canlı kamera + "Dosyadan"); kartın
 * kendisi yalnız durumu gösterir, kamerayı sihirbaz yönetir.
 */
export function VehiclePhotoCapture({
  photo,
  brand,
  onCapture,
  busy = false,
}: {
  photo: PendingVehiclePhoto | null
  /** Fotoğrafın sağ üstünde rozet olarak gösterilen marka. */
  brand?: string
  /** Tarayıcıyı aç. */
  onCapture: () => void
  /** Kare hazırlanıyor (sıkıştırma). */
  busy?: boolean
}) {
  const [zoomOpen, setZoomOpen] = useState(false)

  return (
    <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
      <div className="flex items-center gap-2 text-sm font-medium text-primary">
        <Car className="size-4" /> {photo ? "Aracın fotoğrafı" : "Aracın fotoğrafını çekin"}
      </div>

      {busy ? (
        <div className="flex items-center gap-2 py-1 text-sm text-muted-foreground-strong">
          <Loader2 className="size-4 animate-spin" /> Fotoğraf hazırlanıyor…
        </div>
      ) : photo ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-md">
            <Button
              type="button"
              variant="ghost"
              size="tile"
              className="w-full"
              aria-label="Araç fotoğrafını büyüt"
              onClick={() => setZoomOpen(true)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- bellekteki blob önizlemesi */}
              <img src={photo.previewUrl} alt="Aracın önü" className="aspect-video w-full object-cover" />
            </Button>
            {/* Fotoğraftan (ya da ruhsattan) okunan marka; tıklama fotoğrafa geçer. */}
            {brand?.trim() && (
              <Badge className="pointer-events-none absolute top-2 right-2 h-6 px-2.5 text-sm shadow-sm">
                {brand}
              </Badge>
            )}
            <Button
              type="button"
              variant="outline"
              className="absolute bottom-2 left-2 gap-1.5 shadow-sm"
              onClick={onCapture}
            >
              <RotateCcw className="size-4" /> Tekrar çek
            </Button>
          </div>
          <p className="text-xs text-muted-foreground-strong">Kabul kaydına “Ön” fotoğrafı olarak eklenecek.</p>
          <PhotoLightbox
            photos={[{ id: photo.requestId, label: "Aracın önü", fileUrl: photo.previewUrl }]}
            index={0}
            onIndexChange={() => {}}
            open={zoomOpen}
            onOpenChange={setZoomOpen}
          />
        </div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground-strong">
            Aracın önünü plaka görünecek şekilde çekin; kabul kaydına eklenir.
          </p>
          {/* Zorunlu değil, yalnız uyarı (#1117): Devam'ı durdurmaz. Kalıcı bir
              durum notu olduğu için role="note" (Alert varsayılanı "alert"
              her çizimde ekran okuyucuya bağırır). */}
          <Alert variant="warning" role="note">
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>
              Fotoğraf çekilmedi. Devam edebilirsiniz; kabul kaydında aracın ön fotoğrafı olmaz.
            </AlertDescription>
          </Alert>
          <Button type="button" variant="foreground" className="w-full gap-2" onClick={onCapture}>
            <Camera className="size-4" /> Kamera
          </Button>
        </>
      )}
    </div>
  )
}
