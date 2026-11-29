// Saf (veritabanı bağımsız): scripts/ de içe aktarabilsin diye account.ts'ten ayrıldı.

/** Hesap atölyesi: en eski `createdAt`; eşitlikte en küçük id. */
export function pickAccountWorkshopId(rows: readonly { id: string; createdAt: Date }[]): string {
  if (rows.length === 0) throw new Error("Hesap atölyesi seçilemedi: atölye yok.")
  let best = rows[0]
  for (const r of rows) {
    const dt = r.createdAt.getTime() - best.createdAt.getTime()
    if (dt < 0 || (dt === 0 && r.id < best.id)) best = r
  }
  return best.id
}

/**
 * Adaylardan yalnız hesap atölyelerini bırakır (#1094). Şubeler hesabın paketini
 * devraldığı için (#1050) hesap başına tek işlem yapılması gereken yerlerde
 * (paket yaşam döngüsü e-postaları) kullanılır. `orgWorkshops`, adayların
 * kuruluşlarındaki tüm müşteri atölyeleridir. Kuruluşsuz atölye kendi hesabıdır;
 * kuruluşu için satır gelmeyen aday da öyle sayılır (`resolveBillingAccount` ile aynı).
 */
export function filterAccountWorkshops<T extends { id: string; organizationId: string | null }>(
  candidates: readonly T[],
  orgWorkshops: readonly { id: string; organizationId: string | null; createdAt: Date }[],
): T[] {
  const rowsByOrg = new Map<string, { id: string; createdAt: Date }[]>()
  for (const row of orgWorkshops) {
    if (!row.organizationId) continue
    const rows = rowsByOrg.get(row.organizationId)
    if (rows) rows.push(row)
    else rowsByOrg.set(row.organizationId, [row])
  }
  const accountIdByOrg = new Map<string, string>()
  for (const [organizationId, rows] of rowsByOrg) accountIdByOrg.set(organizationId, pickAccountWorkshopId(rows))
  return candidates.filter((w) => {
    if (!w.organizationId) return true
    const accountId = accountIdByOrg.get(w.organizationId)
    return accountId == null || accountId === w.id
  })
}
