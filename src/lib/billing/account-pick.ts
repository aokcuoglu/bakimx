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

type OrgWorkshopRow<K extends string> = { id: string; organizationId: string | null; createdAt: Date } & Record<K, Date | null>

function sameDate(a: Date | null, b: Date | null): boolean {
  if (a == null || b == null) return a === b
  return a.getTime() === b.getTime()
}

/**
 * Hesap başına tek gönderim için adayları süzer (#1094). Şubeler hesabın
 * paketini devraldığı için (#1050) hesap atölyesiyle aynı tarihte biter ve sahip
 * aynı e-postayı şube sayısı kadar alırdı.
 *
 * Varsayım: şube satırı hesabı birebir yansıtır. Bu garanti DEĞİLDİR (#1050
 * öncesi açılmış ya da kendi paketini almış şubeler; plan alanları geri
 * doldurulmadı; paket aktivasyonu `trialEndsAt`'i temizlemez; `rejectWorkshop`
 * yalnız hesabın `approvalStatus`'unu değiştirir) ve şube girişte kendi
 * satırıyla kapılanır. Garanti olması da gerekmez: kilitlemeyen kayma için ayrı
 * eşitleme yapılmaz (#1128). Bu yüzden şube YALNIZ iki koşul birlikte sağlanınca
 * atlanır: hesap atölyesi de aynı süpürmenin adayıdır VE şubenin `dateField`'i
 * (deneme: `trialEndsAt`, abonelik: `currentPeriodEnd`) hesabınkiyle aynıdır —
 * yani hesap gerçekten aynı e-postayı alacaktır. Hesap aday değilse şubelerin
 * hiçbiri atlanmaz (bu değişiklikten önceki davranış); tarihi kaymış şube de
 * kendi uyarısını alır. null yalnız null'a eşittir.
 *
 * `orgWorkshops`, adayların kuruluşlarındaki tüm müşteri atölyeleridir. Kuruluşsuz
 * atölye kendi hesabıdır; kuruluşu için satır gelmeyen aday da öyle sayılır
 * (`resolveBillingAccount` ile aynı).
 */
export function filterAccountWorkshops<
  K extends string,
  T extends { id: string; organizationId: string | null } & Record<K, Date | null>,
>(candidates: readonly T[], orgWorkshops: readonly OrgWorkshopRow<K>[], dateField: K): T[] {
  const rowsByOrg = new Map<string, OrgWorkshopRow<K>[]>()
  for (const row of orgWorkshops) {
    if (!row.organizationId) continue
    const rows = rowsByOrg.get(row.organizationId)
    if (rows) rows.push(row)
    else rowsByOrg.set(row.organizationId, [row])
  }
  const accountByOrg = new Map<string, OrgWorkshopRow<K>>()
  for (const [organizationId, rows] of rowsByOrg) {
    const accountId = pickAccountWorkshopId(rows)
    const account = rows.find((r) => r.id === accountId)
    if (account) accountByOrg.set(organizationId, account)
  }
  const candidateById = new Map(candidates.map((w) => [w.id, w]))
  return candidates.filter((w) => {
    if (!w.organizationId) return true
    const account = accountByOrg.get(w.organizationId)
    if (!account || account.id === w.id) return true
    const accountCandidate = candidateById.get(account.id)
    if (!accountCandidate) return true
    return !sameDate(w[dateField], accountCandidate[dateField])
  })
}
