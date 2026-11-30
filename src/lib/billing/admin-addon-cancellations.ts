// Saf (veritabanı bağımsız): scripts/ de içe aktarabilsin diye yalnız göreli içe aktarım.
import { addonName, parseAddonCancellations, type AddonCancellationEntry } from "./addon-cancellation"
import { currentPaidAddonKeys, type AddonOrderKey } from "./addon-pricing"
import { currentPaidBranchSlots } from "./branch-slots"

/**
 * Admin'in bekleyen dönem sonu iptallerini görmesi ve temizlemesi (#1174) — saf kararlar.
 *
 * Kural: girdi YALNIZ anlamsızlaştığında kırpılır/düşer (anahtar artık ücretli
 * değil, ya da ek şube girdisinin kapatacağı ücretli hak kalmadı). Vadesi geçmiş
 * ama geçerli bir girdi tarihe bakılarak ASLA silinmez: onu faturalama
 * işlemi/cron uygular ya da admin açıkça kaldırır.
 */

/** Ek şube girdisinin adedi admin değişikliğinden önce/sonra; `after: 0` = girdi silindi. */
export type BranchSlotCancellationChange = { before: number; after: number }

export type BranchSlotPrune = {
  kept: AddonCancellationEntry[]
  changed: boolean
  /** Ek şube girdisi değiştiyse önce/sonra adedi; değişmediyse ya da girdi yoksa null. */
  branchSlot: BranchSlotCancellationChange | null
}

/**
 * Ücretli ek şube hakkı `paidAfter`'a indiğinde `multiBranch` girdisi: adet
 * ücretli hakkın üstündeyse ona kırpılır, ücretli hak kalmadıysa silinir.
 * `paidAfter`, özellik süzgecinden geçmiş etkin ücretli haktır
 * (`currentPaidBranchSlots`). Öteki girdilere dokunulmaz.
 */
export function pruneBranchSlotCancellation(
  entries: readonly AddonCancellationEntry[],
  paidAfter: number,
): BranchSlotPrune {
  const paid = Math.max(0, paidAfter)
  const entry = entries.find((e) => e.key === "multiBranch")
  if (!entry || entry.quantity <= paid) return { kept: [...entries], changed: false, branchSlot: null }
  const kept =
    paid <= 0
      ? entries.filter((e) => e !== entry)
      : entries.map((e) => (e === entry ? { ...e, quantity: paid } : e))
  return { kept, changed: true, branchSlot: { before: entry.quantity, after: paid } }
}

export type AddonCancellationPrune = BranchSlotPrune & {
  /** Listeden tamamen düşen girdiler (anahtar artık ücretli değil / ek şube hakkı kalmadı). */
  dropped: AddonCancellationEntry[]
}

/**
 * Admin ek özellik değişikliği sonrası anlamsızlaşan girdiler (#1174). Hesap
 * lisansı girdisi, anahtar bugün ücretli değilse düşer (kapatılacak bir şey
 * kalmadı). "Ücretli" = `currentPaidAddonKeys`: `paidAddons`'ta olup özellikleri
 * `addons`'ta hâlâ açık — `vinLookup` için `vinLookup` + `partsCatalog` birlikte.
 * Admin ekranındaki satır durumu (`buildAdminAddonCancellationRows`) aynı kuralı
 * kullanır; ikisi ayrışırsa "kapanacak" görünen satır ilgisiz bir kayıtla sessizce düşer. Ek şube girdisi anahtardan değil ücretli hak sayısından okunur:
 * `multiBranch` özelliği kapalıysa ya da ücretli hak 0 ise düşer, adet ücretli
 * haktan büyükse kırpılır — `"multiBranch"` hiç `paidAddons`'ta olmasa bile.
 * Girdiler HESABIN değerleridir; çağıran admin yazımından SONRAKİ değerleri verir.
 */
export function pruneMootAddonCancellations(i: {
  entries: readonly AddonCancellationEntry[]
  paidAddons: readonly string[]
  addons: readonly string[]
  extraBranchSlots: number
  paidBranchSlots: number
}): AddonCancellationPrune {
  const paidKeys = new Set<string>(currentPaidAddonKeys({ paidAddons: i.paidAddons, addons: i.addons }))
  const licenseKept = i.entries.filter((e) => e.key === "multiBranch" || paidKeys.has(e.key))
  const branch = pruneBranchSlotCancellation(
    licenseKept,
    currentPaidBranchSlots({ addons: i.addons, paidBranchSlots: i.paidBranchSlots, extraBranchSlots: i.extraBranchSlots }),
  )
  const keptSet = new Set(branch.kept.map((e) => e.key))
  const dropped = i.entries.filter((e) => !keptSet.has(e.key))
  return {
    kept: branch.kept,
    changed: dropped.length > 0 || branch.changed,
    dropped,
    branchSlot: branch.branchSlot,
  }
}

export type AdminAddonCancellationState = "scheduled" | "due" | "moot"

/** Durumların okunur adı (denetim kaydı ekranı). */
export const ADMIN_ADDON_CANCELLATION_STATE_LABELS: Record<AdminAddonCancellationState, string> = {
  scheduled: "Planlı",
  due: "Vadesi geçti, uygulanmamıştı",
  moot: "Geçersiz",
}

export type AdminAddonCancellationRow = {
  key: AddonOrderKey
  name: string
  /** Girdideki adet (istenen). */
  requestedQuantity: number
  /** Gerçekten kapanacak adet: ek şube girdisinde ücretli hakka çekilmiş; lisansta ücretliyse 1, değilse 0. */
  effectiveQuantity: number
  effectiveAt: Date
  requestedAt: Date
  requestedByUserId: string | null
  state: AdminAddonCancellationState
  /**
   * Dönem, iptal istendikten sonra bir yenilemeyle uzadı mı (`currentPeriodEnd > effectiveAt`)?
   * Uzadıysa yenileme bu kalem olmadan ödenmiştir; girdiyi kaldırmak onu bedelsiz uzatır.
   */
  periodExtended: boolean
}

/** Ek şube girdisinin admin'deki adı; öteki anahtarlar katalog adını taşır. */
export const BRANCH_SLOT_CANCELLATION_NAME = "Ek şube hakkı"

export function adminAddonCancellationName(key: string): string {
  return key === "multiBranch" ? BRANCH_SLOT_CANCELLATION_NAME : addonName(key)
}

/**
 * Admin atölye detayında listelenecek satırlar: hesabın `addonCancellations`'ındaki
 * HER girdi (süzülmez). Durum: anlamsızsa `moot`, vadesi geçmişse `due`, yoksa
 * `scheduled`. Anlamsızlık kırpmayla (`pruneMootAddonCancellations`) aynı ücretli
 * anahtar kuralından (`currentPaidAddonKeys`) okunur.
 */
export function buildAdminAddonCancellationRows(i: {
  addonCancellations: unknown
  paidAddons: readonly string[]
  addons: readonly string[]
  extraBranchSlots: number
  paidBranchSlots: number
  currentPeriodEnd: Date | null
  now?: Date
}): AdminAddonCancellationRow[] {
  const now = i.now ?? new Date()
  const paidSlots = currentPaidBranchSlots({
    addons: i.addons,
    paidBranchSlots: i.paidBranchSlots,
    extraBranchSlots: i.extraBranchSlots,
  })
  const paidKeys = new Set<string>(currentPaidAddonKeys({ paidAddons: i.paidAddons, addons: i.addons }))
  return parseAddonCancellations(i.addonCancellations).map((entry) => {
    const effectiveQuantity =
      entry.key === "multiBranch"
        ? Math.min(entry.quantity, paidSlots)
        : paidKeys.has(entry.key)
          ? entry.quantity
          : 0
    const state: AdminAddonCancellationState =
      effectiveQuantity <= 0 ? "moot" : entry.effectiveAt.getTime() <= now.getTime() ? "due" : "scheduled"
    return {
      key: entry.key,
      name: adminAddonCancellationName(entry.key),
      requestedQuantity: entry.quantity,
      effectiveQuantity,
      effectiveAt: entry.effectiveAt,
      requestedAt: entry.requestedAt,
      requestedByUserId: entry.requestedByUserId,
      state,
      periodExtended: i.currentPeriodEnd !== null && i.currentPeriodEnd.getTime() > entry.effectiveAt.getTime(),
    }
  })
}
