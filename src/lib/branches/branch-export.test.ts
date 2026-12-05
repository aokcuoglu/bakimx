import { describe, expect, test } from "bun:test"
import {
  BRANCH_EXPORT_META,
  bpsToCsvPercent,
  branchExportFilename,
  collectionExportRow,
  csvPhone,
  csvDateTime,
  customerExportRow,
  kurusToCsvAmount,
  orderExportRows,
  vehicleExportRow,
  type CollectionExportInput,
  type CustomerExportInput,
  type OrderExportInput,
  type VehicleExportInput,
} from "@/lib/branches/branch-export"
import { BRANCH_EXPORT_DATASETS } from "@/lib/validations/branch"

const created = new Date("2026-11-30T21:30:00Z") // İstanbul: 01.12.2026 00:30

const individual = {
  id: "c1",
  type: "individual",
  firstName: "Ayşe",
  lastName: "Yılmaz",
  fullName: "Ayşe Yılmaz",
  companyName: null,
  contactName: null,
  phone: "05551112233",
}
const corporate = { ...individual, id: "c2", type: "corporate", companyName: "Acme Ltd.", contactName: "Veli" }

const customerInput: CustomerExportInput = {
  ...individual,
  phone2: null,
  email: "a@b.com",
  city: "İstanbul",
  district: null,
  address: null,
  identityNumber: null,
  taxNumber: null,
  taxOffice: null,
  notes: null,
  tag: "vip",
  source: "google",
  priceGroup: "discounted",
  discountRate: 1850,
  riskNote: null,
  whatsappConsent: true,
  smsConsent: false,
  emailConsent: false,
  kvkkApprovedAt: null,
  createdAt: created,
}

const vehicleInput: VehicleExportInput = {
  id: "v1",
  plate: "34ABC123",
  brand: "Fiat",
  model: "Egea",
  commercialName: null,
  vehicleType: "binek",
  modelYear: 2020,
  mileage: 55000,
  vin: null,
  engineNo: null,
  color: null,
  fuelType: "dizel",
  transmission: "manuel",
  firstRegistrationDate: null,
  engineDisplacement: null,
  enginePower: null,
  inspectionValidUntil: null,
  notes: null,
  createdAt: created,
  customer: individual,
}

const item = (over: Partial<OrderExportInput["items"][number]> = {}): OrderExportInput["items"][number] => ({
  type: "part",
  name: "Yağ filtresi",
  sku: "YF1",
  brand: "Bosch",
  quantity: 2,
  unit: "adet",
  unitPrice: 10000,
  totalPrice: null,
  includeVat: true,
  note: null,
  ...over,
})

const orderInput = (items: OrderExportInput["items"], over: Partial<OrderExportInput> = {}): OrderExportInput => ({
  workOrderNo: "IE-1",
  status: "delivered",
  arrivalReason: "maintenance",
  createdAt: created,
  completedAt: null,
  technicianName: "Usta Ali",
  assignedTechnician: null,
  discountAmount: null,
  taxRate: 2000,
  invoiceNo: null,
  invoiceDate: null,
  notes: null,
  intakeForm: {
    mileageAtIntake: 1000,
    customerComplaint: "Ses var",
    vehicle: { plate: "34ABC123", brand: "Fiat", model: "Egea" },
    customer: individual,
  },
  items,
  collections: [],
  ...over,
})

const collectionInput: CollectionExportInput = {
  id: "p1",
  paymentDate: created,
  amount: 123450,
  currency: "TRY",
  method: "credit_card",
  status: "completed",
  referenceNo: null,
  note: null,
  cancellationReason: null,
  createdAt: created,
  customer: corporate,
  serviceOrder: { workOrderNo: "IE-1" },
}

describe("başlık ve satır uzunluğu", () => {
  test("dört veri kümesinin satırı başlıkla aynı uzunlukta", () => {
    expect(BRANCH_EXPORT_DATASETS.length).toBe(4)
    expect(customerExportRow(customerInput).length).toBe(BRANCH_EXPORT_META.customers.headers.length)
    expect(vehicleExportRow(vehicleInput).length).toBe(BRANCH_EXPORT_META.vehicles.headers.length)
    for (const rows of [orderExportRows(orderInput([item()])), orderExportRows(orderInput([]))]) {
      for (const row of rows) expect(row.length).toBe(BRANCH_EXPORT_META.orders.headers.length)
    }
    expect(collectionExportRow(collectionInput).length).toBe(BRANCH_EXPORT_META.cashbox.headers.length)
  })

  test("maliyet ve iç not sütunu yok", () => {
    const all = BRANCH_EXPORT_DATASETS.flatMap((d) => BRANCH_EXPORT_META[d].headers).join("|").toLowerCase()
    for (const banned of ["alış", "tedarik", "maliyet", "marj", "iç not"]) expect(all).not.toContain(banned)
  })
})

describe("iş emri satırları", () => {
  test("iki kalem iki satır, kalemsiz emir tek satır", () => {
    expect(orderExportRows(orderInput([item(), item({ name: "İşçilik", type: "labor" })])).length).toBe(2)
    const empty = orderExportRows(orderInput([]))
    expect(empty.length).toBe(1)
    expect(empty[0].slice(-10).every((c) => c === "")).toBe(true)
  })

  test("toplamlar kalemlerden hesaplanır, saklanan toplam kullanılmaz", () => {
    // 2 x 100,00 = 200,00; KDV %20 = 40,00; toplam 240,00; 100,00 ödenmiş.
    const [row] = orderExportRows(
      orderInput([item()], {
        collections: [
          { amount: 10000, status: "completed" },
          { amount: 99999, status: "cancelled" },
        ],
      }),
    )
    const h = BRANCH_EXPORT_META.orders.headers
    const at = (name: string) => row[h.indexOf(name)]
    expect(at("Genel Toplam (TL)")).toBe("240,00")
    expect(at("Ödenen (TL)")).toBe("100,00")
    expect(at("Kalan (TL)")).toBe("140,00")
    expect(at("Ödeme Durumu")).toBe("Kısmi ödeme")
    expect(at("KDV Oranı (%)")).toBe("20")
    expect(at("Kalem Toplamı (TL)")).toBe("200,00")
    expect(at("Durum")).toBe("Teslim Edildi")
    expect(at("Geliş Nedeni")).toBe("Bakım")
    expect(at("Usta")).toBe("Usta Ali")
    expect(at("Kalem Türü")).toBe("Yedek Parça")
  })

  test("atanmış teknisyen adı yazılı adı geçer; ondalık miktar virgüllü", () => {
    const [row] = orderExportRows(
      orderInput([item({ quantity: 1.5, unit: "litre" })], { assignedTechnician: { fullName: "Mehmet" } }),
    )
    const h = BRANCH_EXPORT_META.orders.headers
    expect(row[h.indexOf("Usta")]).toBe("Mehmet")
    expect(row[h.indexOf("Miktar")]).toBe("1,5")
    expect(row[h.indexOf("Birim")]).toBe("Litre")
  })
})

describe("biçimleyiciler", () => {
  test("tutar ondalık virgülle, binlik ayracı ve simge yok", () => {
    expect(kurusToCsvAmount(123450)).toBe("1234,50")
    expect(kurusToCsvAmount(5)).toBe("0,05")
    expect(kurusToCsvAmount(-5000)).toBe("-50,00")
    expect(kurusToCsvAmount(null)).toBe("")
    expect(bpsToCsvPercent(1850)).toBe("18,5")
    expect(collectionExportRow(collectionInput)[6]).toBe("1234,50")
  })

  test("UTC süreçte İstanbul 00:30 doğru günde kalır", () => {
    expect(csvDateTime(created)).toContain("01.12.2026")
    expect(branchExportFilename("Kadıköy Şube", "customers", created)).toContain("2026-12-01")
  })

  test("kurumsal müşteri unvanla, bireysel ad soyadla yazılır", () => {
    expect(collectionExportRow(collectionInput)[2]).toBe("Acme Ltd.")
    expect(customerExportRow(customerInput)[2]).toBe("Ayşe Yılmaz")
    expect(customerExportRow(customerInput)[19]).toBe("Evet")
    expect(customerExportRow(customerInput)[20]).toBe("Hayır")
  })

  test("dosya adı ASCII ve veri kümesine göre", () => {
    const name = branchExportFilename("Çankaya Şubesi İğdır", "orders", created)
    expect(name.startsWith("bakimx-cankaya-subesi")).toBe(true)
    expect(name.endsWith("-is-emirleri-2026-12-01.csv")).toBe(true)
    expect(/^[\x20-\x7e]+$/.test(name)).toBe(true)
    expect(branchExportFilename("!!!", "cashbox", created)).toBe("bakimx-sube-kasa-hareketleri-2026-12-01.csv")
  })
})

describe("telefon biçimi", () => {
  test("10 haneli Türk numarası 0544 515 74 08 biçimine gelir (+90 dahil)", () => {
    expect(csvPhone("05445157408")).toBe("0544 515 74 08")
    expect(csvPhone("+905445157408")).toBe("0544 515 74 08")
    expect(csvPhone("5445157408")).toBe("0544 515 74 08")
    expect(csvPhone("0544 515 74 08")).toBe("0544 515 74 08")
  })
  test("başka değerler olduğu gibi geçer", () => {
    expect(csvPhone("+4915112345678")).toBe("+4915112345678")
    expect(csvPhone("123")).toBe("123")
    expect(csvPhone(null)).toBeNull()
  })
  test("dört telefon sütunu da biçimlenir", () => {
    const withPhone = { ...individual, phone: "+905445157408" }
    expect(customerExportRow({ ...customerInput, phone: "+905445157408", phone2: "05445157409" }).slice(4, 6)).toEqual([
      "0544 515 74 08",
      "0544 515 74 09",
    ])
    expect(vehicleExportRow({ ...vehicleInput, customer: withPhone })[18]).toBe("0544 515 74 08")
    const [order] = orderExportRows(orderInput([], { intakeForm: { ...orderInput([]).intakeForm, customer: withPhone } }))
    expect(order[BRANCH_EXPORT_META.orders.headers.indexOf("Müşteri Telefonu")]).toBe("0544 515 74 08")
    expect(collectionExportRow({ ...collectionInput, customer: { ...corporate, phone: "+905445157408" } })[3]).toBe("0544 515 74 08")
  })
})
