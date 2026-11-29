/**
 * Liste ve kaydetme anlarının mikro geri bildirimleri (#1104).
 *
 * Teknisyen kontrol listesinde doğan üç animasyon (`check-pop`, `item-done`,
 * `row-remove` — keyframe'leri `globals.css`te, BAK-21 / BAK-24) yönetim
 * ekranlarına buradan dağılır. Çağrı yeri keyframe ya da süre yazmaz, bu
 * sınıfları kullanır; böylece "hareketi azalt" koruması (`motion-safe:`) tek
 * yerde durur ve unutulamaz. Kapı: `src/lib/motion.test.ts`.
 */
export const MOTION = {
  /** Yeni eklenen satır: kısa bir yeşil parlama bırakarak belirir. */
  rowAdded: "motion-safe:animate-item-done",
  /**
   * Silinen satır: sağa kayarak söner. Animasyon boyunca tıklanamaz; satır
   * `rowRemoveDelayMs()` sonra listeden düşer.
   */
  rowRemoving: "pointer-events-none motion-safe:animate-row-remove",
  /** Onay işareti ("Kaydedildi", "Eklendi") yerine otururken hafifçe büyür. */
  confirmPop: "motion-safe:animate-check-pop",
  /** İlerleme çubuğu / ölçer dolgusu yeni değere akarak ulaşır. */
  meterFill: "motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-enter",
} as const

/** `row-remove` animasyonunun süresi — `--animate-row-remove` ile aynı. */
export const ROW_REMOVE_MS = 200

/**
 * Satırın listeden düşmeden önce bekleyeceği süre. Hareket azaltma tercihinde
 * animasyon çalışmaz, satır da beklemeden gider.
 */
export function rowRemoveDelayMs(): number {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return 0
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ROW_REMOVE_MS
}
