import type { OrderStatus } from "@prisma/client"
import { formatTRY } from "@/lib/format"
import { previewNames } from "@/lib/orders/next-step"
import { isOrderLocked } from "@/lib/status-transitions"

/**
 * İş emri "Eksikler" listesi (#1146): emirde olması gereken adımlardan hangisi
 * tamam, hangisi eksik. Teslim kapısı değildir — kapılar `pricing-guard` ve
 * `parts-request-guard`te kalır, bu liste onların sonucunu da okur; yalnız
 * ofis kullanıcısına "ne kaldı?" sorusunun tek bakışlık cevabını verir.
 *
 * Saf modül: girdiler bileşenden gelir, satır kuralları birim testinde sabitlenir.
 */

/** Eksik satırın eylemi; bileşen her birini mevcut bir akışa bağlar. */
export type OrderChecklistAction =
  | "assign"
  | "complaint"
  | "photo"
  | "addItem"
  | "items"
  | "approval"
  | "collect"

export type OrderChecklistGroup = "ekip" | "foto" | "kalem" | "onay"

export type OrderChecklistItem = {
  key: string
  group: OrderChecklistGroup
  done: boolean
  /** Tamamsa ne tamam, eksikse ne eksik: "Usta atandı" / "Usta atanmadı". */
  label: string
  /** Eksik ad listesi ("Arka, Sol yan, +3") ya da ek bilgi; yoksa null. */
  detail: string | null
  action: OrderChecklistAction
  /** Eksik satırdaki eylem düğmesinin metni. */
  actionLabel: string
}

export type OrderChecklistInput = {
  status: string
  /** Ekip özelliği yoksa usta satırı çizilmez (atama yapılamaz). */
  canTeam: boolean
  assigned: boolean
  complaint: string
  /** Fotoğraf kontrol listesi özelliği yoksa (Lite) foto satırı çizilmez. */
  canUsePhotoChecklist: boolean
  /** Çekilmemiş zorunlu açıların adları. */
  missingRequiredPhotos: readonly string[]
  itemCount: number
  /** Fiyatı girilmemiş kalemlerin adları (`findUnpricedItems`). */
  unpricedNames: readonly string[]
  /** Emirdeki parça talebi sayısı (karar verilmiş dahil); 0 → satır yok. */
  partsRequestCount: number
  /** Karar bekleyen taleplerin adları (`findUndecidedPartsRequests`). */
  undecidedNames: readonly string[]
  approval: "verified" | "pending" | "none"
  /** Kasa açık ve tutar girilmişse kalan; değilse null (satır yok). */
  remaining: number | null
}

/**
 * Listenin satırları, sabit sırayla (ekip → fotoğraf → kalemler → onay/tahsilat).
 * Teslim edilmiş ya da iptal emirde liste yoktur → null: kapanmış kabulde eksik
 * yarım iş değil, kayıttır (#913 ile aynı kural).
 */
export function orderChecklist(input: OrderChecklistInput): OrderChecklistItem[] | null {
  if (isOrderLocked(input.status as OrderStatus)) return null
  const items: OrderChecklistItem[] = []

  if (input.canTeam) {
    items.push({
      key: "usta",
      group: "ekip",
      done: input.assigned,
      label: input.assigned ? "Usta atandı" : "Usta atanmadı",
      detail: null,
      action: "assign",
      actionLabel: "Usta ata",
    })
  }

  const hasComplaint = input.complaint.trim().length > 0
  items.push({
    key: "sikayet",
    group: "ekip",
    done: hasComplaint,
    label: hasComplaint ? "Müşteri şikayeti girildi" : "Müşteri şikayeti girilmedi",
    detail: null,
    action: "complaint",
    actionLabel: "Şikayet yaz",
  })

  if (input.canUsePhotoChecklist) {
    const missing = input.missingRequiredPhotos
    items.push({
      key: "foto",
      group: "foto",
      done: missing.length === 0,
      label: missing.length === 0 ? "Zorunlu fotoğraflar tamam" : `${missing.length} zorunlu açı eksik`,
      detail: previewNames(missing),
      action: "photo",
      actionLabel: "Fotoğraf çek",
    })
  }

  const hasItems = input.itemCount > 0
  items.push({
    key: "kalem",
    group: "kalem",
    done: hasItems,
    label: hasItems ? `${input.itemCount} kalem eklendi` : "Henüz kalem yok",
    detail: null,
    action: "addItem",
    actionLabel: "Kalem ekle",
  })

  // Kalem yokken "fiyat" satırı anlamsız; kalem satırı zaten eksik görünür.
  if (hasItems) {
    const unpriced = input.unpricedNames
    items.push({
      key: "fiyat",
      group: "kalem",
      done: unpriced.length === 0,
      label: unpriced.length === 0 ? "Tüm kalemlerin fiyatı girildi" : `${unpriced.length} kalemin fiyatı girilmemiş`,
      detail: previewNames(unpriced),
      action: "items",
      actionLabel: "Fiyat gir",
    })
  }

  if (input.partsRequestCount > 0) {
    const undecided = input.undecidedNames
    items.push({
      key: "talep",
      group: "kalem",
      done: undecided.length === 0,
      label:
        undecided.length === 0
          ? "Parça talepleri karara bağlandı"
          : `${undecided.length} parça talebi karar bekliyor`,
      detail: previewNames(undecided),
      action: "items",
      actionLabel: "Karar ver",
    })
  }

  items.push({
    key: "onay",
    group: "onay",
    done: input.approval === "verified",
    label:
      input.approval === "verified"
        ? "Müşteri onayı alındı"
        : input.approval === "pending"
          ? "Müşteri onayı bekleniyor"
          : "Müşteri onayı alınmadı",
    detail: null,
    action: "approval",
    actionLabel: "Onaya git",
  })

  if (input.remaining != null) {
    const paid = input.remaining <= 0
    items.push({
      key: "tahsilat",
      group: "onay",
      done: paid,
      label: paid ? "Tahsilat tamam" : "Tahsilat bekliyor",
      detail: paid ? null : `Kalan ${formatTRY(input.remaining)}`,
      action: "collect",
      actionLabel: "Tahsilat al",
    })
  }

  return items
}

/** Başlıktaki sayaç: "2 eksik" / "Eksik yok". */
export function checklistSummary(items: readonly OrderChecklistItem[]): { missing: number; total: number } {
  return { missing: items.filter((item) => !item.done).length, total: items.length }
}
