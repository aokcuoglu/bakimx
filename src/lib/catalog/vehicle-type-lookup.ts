/**
 * Query-string ayrıştırıcıları — admin araç kataloğu route'ları (#1295).
 *
 * Saf modül: Prisma'ya dokunmaz, route'lardan bağımsız test edilir.
 */

/** Tek istekte ad çözümlenecek en fazla araç tipi sayısı. */
export const MAX_VEHICLE_TYPE_IDS = 500

function toPositiveInteger(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const n = Number(trimmed)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/** `"1,2,2, 3"` → `[1, 2, 3]`; pozitif tamsayı olmayan parçalar atılır, en fazla 500 kimlik. */
export function parseVehicleTypeIds(raw: string | null): number[] {
  if (!raw) return []
  const ids = new Set<number>()
  for (const part of raw.split(",")) {
    const id = toPositiveInteger(part)
    if (id === null) continue
    ids.add(id)
    if (ids.size >= MAX_VEHICLE_TYPE_IDS) break
  }
  return [...ids]
}

/** Pozitif tamsayı kimlik ya da `null`. */
export function parsePositiveId(raw: string | null): number | null {
  if (raw === null) return null
  return toPositiveInteger(raw)
}
