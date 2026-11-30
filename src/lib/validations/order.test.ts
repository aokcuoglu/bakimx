import { test, expect } from "bun:test"
import { orderInvoiceSchema } from "./order"

test("orderInvoiceSchema boş değerleri kabul eder (alan temizleme)", () => {
  const r = orderInvoiceSchema.safeParse({ invoiceNo: "", invoiceDate: "" })
  expect(r.success).toBe(true)
})

test("orderInvoiceSchema fatura numarasını kırpar", () => {
  const r = orderInvoiceSchema.safeParse({ invoiceNo: "  ABC-2026-001  ", invoiceDate: "" })
  expect(r.success).toBe(true)
  if (r.success) expect(r.data.invoiceNo).toBe("ABC-2026-001")
})

test("orderInvoiceSchema 50 karakteri aşan numarayı reddeder", () => {
  const r = orderInvoiceSchema.safeParse({ invoiceNo: "X".repeat(51), invoiceDate: "" })
  expect(r.success).toBe(false)
})

test("orderInvoiceSchema GG.AA.YYYY biçimini kabul eder", () => {
  const r = orderInvoiceSchema.safeParse({ invoiceNo: "", invoiceDate: "31.07.2026" })
  expect(r.success).toBe(true)
})

test("orderInvoiceSchema ISO ve serbest metin tarihi reddeder", () => {
  expect(orderInvoiceSchema.safeParse({ invoiceNo: "", invoiceDate: "2026-07-31" }).success).toBe(false)
  expect(orderInvoiceSchema.safeParse({ invoiceNo: "", invoiceDate: "dün" }).success).toBe(false)
})

import { partAddFormSchema, purchaseItemCreateSchema } from "./order"

const partForm = {
  source: "stock" as const,
  brand: "Mann",
  sku: "C27125",
  name: "Yağ filtresi",
  quantity: "1",
  unit: "adet" as const,
  unitPrice: "",
  supplierName: "",
  supplierId: "",
  purchasePrice: "",
  purchasedAt: "",
  purchasedById: "",
}

test("partAddFormSchema: stok kaynağında maliyet zorunlu değil", () => {
  expect(partAddFormSchema.safeParse(partForm).success).toBe(true)
})

test("partAddFormSchema: dış alımda maliyet fiyatı zorunlu, tedarikçi isteğe bağlı", () => {
  const missing = partAddFormSchema.safeParse({ ...partForm, source: "purchase" })
  expect(missing.success).toBe(false)
  const ok = partAddFormSchema.safeParse({ ...partForm, source: "purchase", purchasePrice: "90,50" })
  expect(ok.success).toBe(true)
})

test("partAddFormSchema: açıklama zorunlu; dış alımda miktar tam sayı", () => {
  expect(partAddFormSchema.safeParse({ ...partForm, name: " " }).success).toBe(false)
  expect(
    partAddFormSchema.safeParse({ ...partForm, source: "purchase", purchasePrice: "1", quantity: "1,5" }).success,
  ).toBe(false)
  expect(partAddFormSchema.safeParse({ ...partForm, quantity: "1,5" }).success).toBe(true)
})

test("purchaseItemCreateSchema: unitPrice kuruş tam sayı, negatif olamaz", () => {
  const base = { serviceOrderId: "o1", name: "Parça", quantity: 1, purchasePriceKurus: 100 }
  const ok = purchaseItemCreateSchema.safeParse({ ...base, unitPrice: "15000" })
  expect(ok.success).toBe(true)
  expect(purchaseItemCreateSchema.safeParse({ ...base, unitPrice: "-1" }).success).toBe(false)
})

test("purchaseItemCreateSchema: tutarlar int4 sınırını aşamaz (20.000.000 ₺)", () => {
  const base = { serviceOrderId: "o1", name: "Parça", quantity: 1, purchasePriceKurus: 100 }
  expect(purchaseItemCreateSchema.safeParse({ ...base, unitPrice: "2000000000" }).success).toBe(true)
  expect(purchaseItemCreateSchema.safeParse({ ...base, unitPrice: "2000000001" }).success).toBe(false)
  expect(purchaseItemCreateSchema.safeParse({ ...base, purchasePriceKurus: 2_000_000_001 }).success).toBe(false)
})

test("partAddFormSchema: aşırı büyük tutar reddedilir", () => {
  expect(partAddFormSchema.safeParse({ ...partForm, unitPrice: "99999999999" }).success).toBe(false)
  expect(
    partAddFormSchema.safeParse({ ...partForm, source: "purchase", purchasePrice: "99999999999" }).success,
  ).toBe(false)
})
