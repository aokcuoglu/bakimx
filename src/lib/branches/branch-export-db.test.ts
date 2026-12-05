import { beforeEach, describe, expect, mock, test } from "bun:test"

/**
 * #1201 — şube dışa aktarma çözümleyicisi ve sayfalama. DB'siz: `@/lib/db`
 * bellek-içi taklit edilir (kendi test dosyası yok, bkz. close-branch-db.test.ts);
 * fonksiyonlara taklit ayrıca açıkça geçilir.
 */
mock.module("server-only", () => ({}))

type W = { id: string; name: string; organizationId: string | null; kind: "customer"; createdAt: Date; closedAt: Date | null }
let workshops: W[] = []
let customerCount = 0
let failOnCall: number | null = null
const deleted = new Set<string>()

type Where = { workshopId?: string; AND?: [{ workshopId: string }, { OR: [{ createdAt: { gt: Date } }, { createdAt: Date; id: { gt: string } }] }] }
const keysetAfter = (w: Where): { at: Date; id: string } | null => {
  if (!w.AND) return null
  const [, { OR }] = w.AND
  return { at: OR[0].createdAt.gt, id: OR[1].id.gt }
}
/** Çok satır aynı `createdAt`'i paylaşır (20'şerli gruplar); sıra (createdAt, id). */
function customerRows() {
  return Array.from({ length: customerCount }, (_, i) => ({
    ...person,
    id: `c${String(i).padStart(5, "0")}`,
    phone2: null, email: null, city: null, district: null, address: null, identityNumber: null,
    taxNumber: null, taxOffice: null, notes: null, tag: "standard", source: null, priceGroup: "standard",
    discountRate: 0, riskNote: null, whatsappConsent: false, smsConsent: false, emailConsent: false,
    kvkkApprovedAt: null, createdAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 20) * 1000),
  })).filter((r) => !deleted.has(r.id))
}
const wheres: { model: string; where: unknown }[] = []
const pageSizes: number[] = []

const person = { id: "p", type: "individual", firstName: "A", lastName: "B", fullName: "A B", companyName: null, contactName: null, phone: "1" }

const db = {
  workshop: {
    findMany: async ({ where }: { where: { organizationId: string } }) =>
      workshops.filter((w) => w.organizationId === where.organizationId),
    findFirst: async ({ where }: { where: { id: string; organizationId: string } }) =>
      workshops.find((w) => w.id === where.id && w.organizationId === where.organizationId) ?? null,
  },
  customer: {
    findMany: async ({ where, take }: { where: Where; take: number }) => {
      wheres.push({ model: "customer", where })
      pageSizes.push(take)
      if (failOnCall !== null && pageSizes.length === failOnCall) throw new Error("db down")
      const after = keysetAfter(where)
      return customerRows()
        .filter((r) => !after || r.createdAt > after.at || (r.createdAt.getTime() === after.at.getTime() && r.id > after.id))
        .slice(0, take)
    },
  },
  vehicle: { findMany: async ({ where }: { where: unknown }) => (wheres.push({ model: "vehicle", where }), []) },
  serviceOrder: { findMany: async ({ where }: { where: unknown }) => (wheres.push({ model: "serviceOrder", where }), []) },
  collectionPayment: { findMany: async ({ where }: { where: unknown }) => (wheres.push({ model: "collectionPayment", where }), []) },
}

mock.module("@/lib/db", () => ({ prisma: db }))

const { resolveBranchExportTarget, branchExportRows, branchExportStream } = await import("./branch-export-db")

const at = (n: number) => new Date(Date.UTC(2026, 0, n))
beforeEach(() => {
  wheres.length = 0
  pageSizes.length = 0
  customerCount = 0
  failOnCall = null
  deleted.clear()
  workshops = [
    { id: "main", name: "Merkez", organizationId: "org", kind: "customer", createdAt: at(1), closedAt: null },
    { id: "b1", name: "Kadıköy", organizationId: "org", kind: "customer", createdAt: at(2), closedAt: null },
    { id: "b2", name: "Eski", organizationId: "org", kind: "customer", createdAt: at(3), closedAt: at(10) },
    { id: "x1", name: "Başkası", organizationId: "other", kind: "customer", createdAt: at(4), closedAt: null },
  ]
})

const call = (workshopId: string, branchId: string) =>
  resolveBranchExportTarget({ workshopId, organizationId: workshops.find((w) => w.id === workshopId)?.organizationId ?? "org" }, branchId, db as never)

describe("resolveBranchExportTarget", () => {
  test("ana şube oturumu açık şubeyi çözer", async () => {
    const r = await call("main", "b1")
    expect(r).toEqual({ ok: true, branch: { id: "b1", name: "Kadıköy" }, accountWorkshopId: "main" })
  })
  test("başka kuruluşun şubesi ve bilinmeyen kimlik 404", async () => {
    expect(await call("main", "x1")).toMatchObject({ ok: false, status: 404 })
    expect(await call("main", "nope")).toMatchObject({ ok: false, status: 404 })
  })
  test("ana şube dışı oturum 403", async () => {
    expect(await call("b1", "b1")).toMatchObject({ ok: false, status: 403 })
  })
  test("ana şubenin kendisi 404", async () => {
    expect(await call("main", "main")).toMatchObject({ ok: false, status: 404 })
  })
  test("kapalı şube 409", async () => {
    expect(await call("main", "b2")).toMatchObject({ ok: false, status: 409 })
  })
})

describe("sorgular ve akış", () => {
  test("her veri kümesi yalnız hedef şubeyle sorgulanır", async () => {
    for (const dataset of ["customers", "vehicles", "orders", "cashbox"] as const) {
      for await (const row of branchExportRows(dataset, "b1", db as never)) void row
    }
    customerCount = 0
    expect(wheres.map((w) => w.model).sort()).toEqual(["collectionPayment", "customer", "serviceOrder", "vehicle"])
    for (const w of wheres) expect(w.where).toEqual({ workshopId: "b1" })
  })

  test("2500 satır 3 sayfada, tekrarsız gelir", async () => {
    customerCount = 2500
    const ids = new Set<string>()
    let n = 0
    for await (const row of branchExportRows("customers", "b1", db as never)) {
      ids.add(String(row[0]))
      n++
    }
    expect(n).toBe(2500)
    expect(ids.size).toBe(2500)
    expect(pageSizes).toEqual([1000, 1000, 1000])
    expect([...ids].sort()).toEqual(customerRows().map((r) => r.id))
    // Sonraki sayfalar da kiracı kapsamını AND içinde taşır.
    for (const w of wheres) expect(JSON.stringify(w.where)).toContain('"workshopId":"b1"')
  })

  test("sayfalama sırasında kayıt silinse de kayma olmaz (imleç satırına bağlı değil)", async () => {
    customerCount = 1500
    const seen: string[] = []
    for await (const row of branchExportRows("customers", "b1", db as never)) {
      seen.push(String(row[0]))
      if (seen.length === 1000) deleted.add(row[0] as string) // imleç satırı silinir
    }
    expect(seen.length).toBe(1500)
    expect(new Set(seen).size).toBe(1500)
  })

  test("ikinci sayfa hata verirse akış reddedilir (yarım dosya başarı sayılmaz)", async () => {
    customerCount = 2500
    failOnCall = 2
    const quiet = console.error
    console.error = () => {}
    try {
      await expect(new Response(branchExportStream("customers", "b1", db as never)).arrayBuffer()).rejects.toThrow()
    } finally {
      console.error = quiet
    }
  })

  test("akış BOM + başlıkla başlar, CRLF ve ; kullanır", async () => {
    customerCount = 2
    const bytes = new Uint8Array(await new Response(branchExportStream("customers", "b1", db as never)).arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const lines = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes).split("\r\n")
    expect(lines[0].slice(1).startsWith("Müşteri Kimliği;Tür;")).toBe(true)
    expect(lines.length).toBe(4) // başlık + 2 satır + sondaki boş
    expect(lines[1].startsWith("c00000;Bireysel;A B;")).toBe(true)
  })

  test("boş küme yalnız başlık yazar", async () => {
    const text = await new Response(branchExportStream("cashbox", "b1", db as never)).text()
    expect(text.split("\r\n").length).toBe(2)
  })
})
