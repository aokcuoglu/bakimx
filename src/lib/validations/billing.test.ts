import { expect, test } from "bun:test"
import { checkoutInAppSchema } from "@/lib/validations/billing"

const validOrder = {
  tier: "pro",
  cycle: "monthly",
  method: "card",
  invoiceTitle: "Örnek Oto Servis",
  taxNumber: "1234567890",
  taxOffice: "Kadıköy",
}

test("ödeme şeması Servis Paketi siparişini kabul eder", () => {
  expect(checkoutInAppSchema.safeParse(validOrder).success).toBe(true)
})

test.each(["lite", "premium"])("ödeme şeması satıştan kalkan %s paketini reddeder (#782)", (tier) => {
  expect(checkoutInAppSchema.safeParse({ ...validOrder, tier }).success).toBe(false)
})

test("ödeme şeması bilinmeyen paketleri reddeder", () => {
  expect(checkoutInAppSchema.safeParse({ ...validOrder, tier: "enterprise" }).success).toBe(false)
})

test("ödeme şeması yeni satışa kapalı Başlangıç paketini reddeder", () => {
  expect(checkoutInAppSchema.safeParse({ ...validOrder, tier: "starter" }).success).toBe(false)
})

test("ek özellik seçimi verilmezse boş dizi (#1053)", () => {
  const r = checkoutInAppSchema.safeParse(validOrder)
  expect(r.success && r.data.addons).toEqual([])
})

test("ek özellik seçimi anahtar dizisi; tekrar ve bilinmeyen reddedilir (#1053)", () => {
  const ok = checkoutInAppSchema.safeParse({ ...validOrder, addons: ["vinLookup", "ocrIntake"] })
  expect(ok.success && ok.data.addons).toEqual(["vinLookup", "ocrIntake"])
  const dup = checkoutInAppSchema.safeParse({ ...validOrder, addons: ["vinLookup", "vinLookup"] })
  expect(dup.success).toBe(false)
  if (!dup.success) expect(dup.error.issues[0]?.message).toBe("Aynı ek özellik birden fazla eklenemez")
  expect(checkoutInAppSchema.safeParse({ ...validOrder, addons: ["eInvoice"] }).success).toBe(false)
  expect(checkoutInAppSchema.safeParse({ ...validOrder, addons: [{ key: "vinLookup", amountMinor: 1 }] }).success).toBe(false)
})
