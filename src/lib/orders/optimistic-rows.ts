/**
 * İyimser satır silmenin geri alınması (#1104). Satır sunucu yanıtı
 * beklenmeden listeden düşer; silme başarısız olursa eski yerine döner.
 */
export function reinsertRow<T extends { id: string }>(rows: readonly T[], row: T, index: number): T[] {
  if (rows.some((r) => r.id === row.id)) return [...rows]
  const at = Math.max(0, Math.min(index, rows.length))
  return [...rows.slice(0, at), row, ...rows.slice(at)]
}

/** Sunucudan gelen listeden, silinmesi sürmekte olan satırları ayıklar. */
export function withoutPending<T extends { id: string }>(rows: readonly T[], pending: ReadonlySet<string>): T[] {
  return pending.size === 0 ? [...rows] : rows.filter((r) => !pending.has(r.id))
}
