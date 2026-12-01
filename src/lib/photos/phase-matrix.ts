import {
  DAMAGE_PHOTO_TYPE,
  PHOTO_PHASE_ORDER,
  PHOTO_TYPES,
  VEHICLE_PHOTO_TYPES,
  type PhotoPhaseKey,
  type PhotoTypeKey,
  type VehiclePhotoTypeKey,
} from "@/lib/constants"

export type PhaseMatrixPhoto = {
  id: string
  type: string
  phase: string
  fileUrl: string | null
  note?: string | null
  fileName?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
}

export type PhaseMatrixCell = {
  phase: PhotoPhaseKey
  photos: PhaseMatrixPhoto[]
}

export type PhaseMatrixRow = {
  type: VehiclePhotoTypeKey
  label: string
  required: boolean
  cells: PhaseMatrixCell[]
}

export function isDamagePhotoType(type: string): boolean {
  return type === DAMAGE_PHOTO_TYPE
}

export function isVehiclePhotoType(type: string): type is VehiclePhotoTypeKey {
  return type in VEHICLE_PHOTO_TYPES
}

export function partitionIntakePhotos<T extends { type: string }>(photos: T[]): {
  vehicle: T[]
  damage: T[]
} {
  const vehicle: T[] = []
  const damage: T[] = []
  for (const photo of photos) {
    if (isDamagePhotoType(photo.type)) damage.push(photo)
    else vehicle.push(photo)
  }
  return { vehicle, damage }
}

function normalizePhase(phase: string | null | undefined): PhotoPhaseKey {
  if (phase === "repair_progress" || phase === "delivery" || phase === "intake") return phase
  return "intake"
}

/**
 * Araç fotoğraflarını tip satırı × aşama hücresi matrisine çevirir.
 * Zorunlu tipler her zaman satırda; opsiyoneller yalnızca en az bir karesi varsa.
 */
export function buildPhotoPhaseMatrix(photos: PhaseMatrixPhoto[]): PhaseMatrixRow[] {
  const byType = new Map<string, PhaseMatrixPhoto[]>()
  for (const photo of photos) {
    if (!isVehiclePhotoType(photo.type)) continue
    const list = byType.get(photo.type) ?? []
    list.push(photo)
    byType.set(photo.type, list)
  }

  const typeKeys = Object.keys(VEHICLE_PHOTO_TYPES) as VehiclePhotoTypeKey[]
  const rows: PhaseMatrixRow[] = []

  for (const type of typeKeys) {
    const meta = PHOTO_TYPES[type as PhotoTypeKey]
    const typePhotos = byType.get(type) ?? []
    if (!meta.required && typePhotos.length === 0) continue

    const cells: PhaseMatrixCell[] = PHOTO_PHASE_ORDER.map((phase) => ({
      phase,
      photos: typePhotos.filter((p) => normalizePhase(p.phase) === phase),
    }))

    rows.push({
      type,
      label: meta.label,
      required: meta.required,
      cells,
    })
  }

  return rows
}

/** Aynı tipte aşama sırasına göre düz liste (lightbox gezintisi). */
export function flattenTypeAcrossPhases(row: PhaseMatrixRow): PhaseMatrixPhoto[] {
  return row.cells.flatMap((cell) => cell.photos)
}

/** Hücrenin görüntülenebilir kareleri (dosyası olanlar); diyalog ve zoom tek kaynaktan okur. */
export function viewablePhotos(cell: PhaseMatrixCell): PhaseMatrixPhoto[] {
  return cell.photos.filter((p) => p.fileUrl)
}

/**
 * Satırın görüntülenebilir TÜM kareleri (zoom carousel): Kabul → Onarım →
 * Teslim, aşama içinde hücre sırası. Dosyası olmayan kare gösterilemez, atlanır.
 * `index`/`total` karenin kendi aşamasındaki sırasını verir ("2/3" etiketi).
 */
export function phaseAllSlides(row: PhaseMatrixRow): {
  phase: PhotoPhaseKey
  photo: PhaseMatrixPhoto
  index: number
  total: number
}[] {
  return row.cells.flatMap((cell) => {
    const viewable = viewablePhotos(cell)
    return viewable.map((photo, index) => ({
      phase: cell.phase,
      photo,
      index,
      total: viewable.length,
    }))
  })
}

export function countFilledPhases(row: PhaseMatrixRow): number {
  return row.cells.filter((c) => c.photos.some((p) => p.fileUrl)).length
}

/** Kanıt sekmesindeki fotoğraf seçicisinin açılacağı aşama: iş emrinin bulunduğu yer. */
export function photoPhaseForStatus(status: string): PhotoPhaseKey {
  if (status === "in_progress" || status === "waiting_parts") return "repair_progress"
  if (status === "ready_for_delivery" || status === "delivered") return "delivery"
  return "intake"
}
