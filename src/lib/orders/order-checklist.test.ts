import { describe, expect, test } from "bun:test"
import { checklistSummary, orderChecklist, type OrderChecklistInput } from "./order-checklist"

const base: OrderChecklistInput = {
  status: "in_progress",
  canTeam: true,
  assigned: true,
  complaint: "Fren sesi",
  canUsePhotoChecklist: true,
  missingRequiredPhotos: [],
  itemCount: 2,
  unpricedNames: [],
  partsRequestCount: 0,
  undecidedNames: [],
  approval: "verified",
  remaining: 0,
}

const keys = (input: OrderChecklistInput) => orderChecklist(input)?.map((item) => item.key)

describe("orderChecklist (#1146)", () => {
  test("her şey tamamsa satırlar ✓ ve sayaç 0 eksik", () => {
    const items = orderChecklist(base)!
    expect(items.map((i) => i.key)).toEqual(["usta", "sikayet", "foto", "kalem", "fiyat", "onay", "tahsilat"])
    expect(items.every((i) => i.done)).toBe(true)
    expect(checklistSummary(items)).toEqual({ missing: 0, total: 7 })
  })

  test("teslim edilmiş ve iptal emirde liste yok", () => {
    expect(orderChecklist({ ...base, status: "delivered" })).toBeNull()
    expect(orderChecklist({ ...base, status: "cancelled" })).toBeNull()
  })

  test("ekip/foto özelliği ya da kasa yoksa ilgili satır çizilmez", () => {
    expect(keys({ ...base, canTeam: false, canUsePhotoChecklist: false, remaining: null })).toEqual([
      "sikayet",
      "kalem",
      "fiyat",
      "onay",
    ])
  })

  test("kalem yoksa fiyat satırı yok, kalem satırı eksik", () => {
    const items = orderChecklist({ ...base, itemCount: 0 })!
    expect(items.some((i) => i.key === "fiyat")).toBe(false)
    const kalem = items.find((i) => i.key === "kalem")!
    expect(kalem).toMatchObject({ done: false, label: "Henüz kalem yok", action: "addItem" })
  })

  test("eksikler ad önizlemesi ve eylemle gelir", () => {
    const items = orderChecklist({
      ...base,
      assigned: false,
      complaint: "  ",
      missingRequiredPhotos: ["Arka", "Sol yan", "Sağ yan"],
      unpricedNames: ["Balata"],
      partsRequestCount: 2,
      undecidedNames: ["Disk"],
      approval: "pending",
      remaining: 70000,
    })!
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]))
    expect(byKey.usta).toMatchObject({ done: false, action: "assign" })
    expect(byKey.sikayet).toMatchObject({ done: false, action: "complaint" })
    expect(byKey.foto).toMatchObject({ done: false, label: "3 zorunlu açı eksik", detail: "Arka, Sol yan, +1" })
    expect(byKey.fiyat).toMatchObject({ done: false, label: "1 kalemin fiyatı girilmemiş", detail: "Balata" })
    expect(byKey.talep).toMatchObject({ done: false, label: "1 parça talebi karar bekliyor", action: "items" })
    expect(byKey.onay).toMatchObject({ done: false, label: "Müşteri onayı bekleniyor" })
    expect(byKey.tahsilat.done).toBe(false)
    expect(byKey.tahsilat.detail).toContain("700")
    expect(checklistSummary(items).missing).toBe(7)
  })

  test("parça talebi varsa ve hepsi kararlıysa satır ✓", () => {
    const talep = orderChecklist({ ...base, partsRequestCount: 1 })!.find((i) => i.key === "talep")!
    expect(talep).toMatchObject({ done: true, label: "Parça talepleri karara bağlandı" })
  })
})
