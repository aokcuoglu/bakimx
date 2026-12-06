import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import type { AgingBucket, CollectionListRow, OpenReceivable } from "@/lib/cashbox/queries"
import {
  CASHBOX_EXPORT_HEADERS,
  COLLECTIONS_TRUNCATED_NOTE,
  RECEIVABLES_TRUNCATED_NOTE,
  applyExportLimit,
  agingCsv,
  agingCsvRows,
  collectionCsvRow,
  collectionsCsv,
  receivableCsvRow,
  receivablesCsv,
} from "@/lib/cashbox/export-csv"

const customer = {
  id: "c1",
  type: "individual",
  firstName: null,
  lastName: null,
  fullName: "Ali Veli",
  companyName: null,
  phone: "+905445157408",
}

function collection(over: Partial<CollectionListRow> = {}): CollectionListRow {
  return {
    id: "p1",
    amount: 150050,
    method: "cash",
    status: "completed",
    paymentDate: "2026-12-01T09:00:00.000Z",
    referenceNo: null,
    note: null,
    cancellationReason: null,
    customer,
    serviceOrder: { id: "o1", workOrderNo: "WO-1", vehicle: { plate: "34ABC123", brand: "Ford", model: "Focus" } },
    ...over,
  }
}

function receivable(over: Partial<OpenReceivable> = {}): OpenReceivable {
  return {
    id: "o1",
    workOrderNo: "WO-1",
    status: "open",
    paymentStatus: "partial",
    grandTotal: 200000,
    paidAmount: 50000,
    remainingAmount: 150000,
    estimatedDeliveryAt: null,
    createdAt: "2026-12-01T09:00:00.000Z",
    customer,
    vehicle: { plate: "34ABC123", brand: "Ford", model: "Focus" },
    ...over,
  }
}

const bucket = (customers: AgingBucket["customers"], over: Partial<AgingBucket> = {}): AgingBucket => ({
  label: "0-7 gün",
  key: "d7",
  totalAmount: 300000,
  count: customers.length,
  customers,
  ...over,
})
const agingCustomer = (name: string, amount: number) => ({ customerId: name, customerName: name, customerPhone: "", amount })

describe("cashbox csv", () => {
  test("formül başlangıçlı hücreler etkisizleştirilir", () => {
    const csv = collectionsCsv([
      collection({ customer: { ...customer, fullName: "=1+1" }, note: "@SUM(A1)", referenceNo: "+cmd" }),
    ])
    expect(csv).toContain("'=1+1")
    expect(csv).toContain("'@SUM(A1)")
    expect(csv).toContain("'+cmd")
    expect(receivablesCsv([receivable({ workOrderNo: "=x" })])).toContain("'=x")
    expect(agingCsv([bucket([agingCustomer("=1+1", 100)])])).toContain("'=1+1")
  })

  test("BOM, CRLF ve ; ayracı", () => {
    const csv = collectionsCsv([collection(), collection()])
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const body = csv.slice(1)
    expect(body.replace(/\r\n/g, "").includes("\n")).toBe(false)
    const lines = body.split("\r\n")
    expect(lines[0]).toBe(CASHBOX_EXPORT_HEADERS.collections.join(";"))
    expect(lines.length).toBe(4)
    expect(lines[3]).toBe("")
  })

  test("sütun sayıları başlıkla aynı", () => {
    expect(collectionCsvRow(collection()).length).toBe(CASHBOX_EXPORT_HEADERS.collections.length)
    expect(receivableCsvRow(receivable()).length).toBe(CASHBOX_EXPORT_HEADERS.receivables.length)
    const buckets = [
      bucket([]),
      bucket([agingCustomer("A", 100), agingCustomer("B", 200)]),
    ]
    for (const b of buckets) {
      for (const row of agingCsvRows(b)) expect(row.length).toBe(CASHBOX_EXPORT_HEADERS.aging.length)
    }
  })

  test("; ve \" içeren hücre tırnaklanır", () => {
    const csv = collectionsCsv([collection({ note: 'a;b "c"' })])
    expect(csv).toContain('"a;b ""c"""')
  })

  test("tutarlar kuruştan virgüllü biçime", () => {
    expect(collectionCsvRow(collection({ amount: 150050 }))[4]).toBe("1500,50")
    const neg = collectionCsvRow(collection({ amount: -5000 }))[4]
    expect(neg).toBe("-50,00")
    expect(collectionsCsv([collection({ amount: -5000 })])).not.toContain("'-50,00")
    expect(receivableCsvRow(receivable())[6]).toBe("1500,00")
  })

  test("telefon biçimlenir, ' almaz", () => {
    expect(collectionCsvRow(collection())[2]).toBe("0544 515 74 08")
    expect(receivablesCsv([receivable()])).not.toContain("'0544")
    expect(collectionsCsv([collection()])).not.toContain("'+90")
    // 10 haneye inmeyen numara ham kalır ve etkisizleştirilir.
    expect(collectionsCsv([collection({ customer: { ...customer, phone: "+4912345" } })])).toContain("'+4912345")
  })

  test("aging toplamı yalnız ilk satırda", () => {
    const rows = agingCsvRows(bucket([agingCustomer("A", 100), agingCustomer("B", 200)]))
    expect(rows[0][1]).toBe("3000,00")
    expect(rows[0][2]).toBe(2)
    expect(rows[1][1]).toBe("")
    expect(rows[1][2]).toBe("")
    expect(rows[1][4]).toBe("2,00")
    expect(agingCsvRows(bucket([])).length).toBe(1)
    expect(agingCsv([bucket([])]).split("\r\n")[1]).toBe("0-7 gün;3000,00;0;;")
  })

  test("route ortak yardımcıyı kullanır, elle CSV kurmaz", () => {
    const src = readFileSync("src/app/api/cashbox/export/route.ts", "utf8")
    expect(src).toContain("@/lib/cashbox/export-csv")
    expect(src).not.toContain('.join(",")')
    expect(src).not.toContain('.join("\\n")')
    expect(src).not.toContain('replace(/"/g')
  })
})

describe("applyExportLimit (#1476)", () => {
  test("sınırı aşmayan listeyi olduğu gibi bırakır", () => {
    expect(applyExportLimit([1, 2, 3], 3)).toEqual({ rows: [1, 2, 3], truncated: false })
  })

  test("sınırı aşınca keser ve truncated işaretler", () => {
    expect(applyExportLimit([1, 2, 3, 4], 3)).toEqual({ rows: [1, 2, 3], truncated: true })
  })

  test("kesilmiş CSV son satırda uyarıyı taşır; yoksa taşımaz", () => {
    const cut = collectionsCsv([collection()], true)
    expect(cut.trimEnd().split("\r\n").at(-1)).toBe(COLLECTIONS_TRUNCATED_NOTE)
    expect(collectionsCsv([collection()]).includes(COLLECTIONS_TRUNCATED_NOTE)).toBe(false)
  })

  test("alacak notu dönem önermez, yaşlandırma raporuna yönlendirir (#1480)", () => {
    const cut = receivablesCsv([receivable()], true)
    expect(cut.trimEnd().split("\r\n").at(-1)).toBe(RECEIVABLES_TRUNCATED_NOTE)
    expect(RECEIVABLES_TRUNCATED_NOTE).not.toContain("dönem")
    expect(RECEIVABLES_TRUNCATED_NOTE).toContain("yaşlandırma")
    // `;` CSV ayracı: notta geçerse hücre tırnaklanır, düz metin olarak okunmaz.
    for (const note of [COLLECTIONS_TRUNCATED_NOTE, RECEIVABLES_TRUNCATED_NOTE]) expect(note).not.toContain(";")
    expect(cut.includes(COLLECTIONS_TRUNCATED_NOTE)).toBe(false)
    expect(receivablesCsv([receivable()]).includes(RECEIVABLES_TRUNCATED_NOTE)).toBe(false)
  })
})
