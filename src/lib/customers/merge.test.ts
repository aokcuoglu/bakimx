import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  CUSTOMER_LINKED_MODELS,
  getCustomerMergePreview,
  MERGE_ERRORS,
  mergeCustomers,
  planCustomerMerge,
  SNAPSHOT_EXCLUDED_FIELDS,
  type MergeCustomerFields,
} from "./merge"

// ---------------------------------------------------------------------------
// Sahte, bellek içi Prisma istemcisi. Yalnız birleştirmenin kullandığı
// sorgu şekillerini destekler; `$transaction` hata olursa durumu geri yükler.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown> & { id: string }
type Where = Record<string, unknown>

const RELATION_TABLES = {
  vehicles: "vehicle",
  intakes: "vehicleIntakeForm",
  quotes: "quote",
  appointments: "appointment",
  reminders: "maintenanceReminder",
  collections: "collectionPayment",
} as const
const FK_TABLES = Object.values(RELATION_TABLES)
const TABLES = ["customer", ...FK_TABLES, "ocrLog", "auditLog"] as const
type Table = (typeof TABLES)[number]
type State = Record<Table, Row[]>

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond && typeof cond === "object" && "in" in (cond as object)) {
      return (cond as { in: unknown[] }).in.includes(row[key])
    }
    return row[key] === cond
  })
}

function createFakeDb(initial: Partial<State>, opts: { failOn?: string } = {}) {
  const state: State = Object.fromEntries(TABLES.map((t) => [t, [...(initial[t] ?? [])]])) as State
  const calls: string[] = []
  const hit = (op: string) => {
    calls.push(op)
    if (opts.failOn === op) throw new Error(`boom: ${op}`)
  }

  const counts = (customerId: string) =>
    Object.fromEntries(
      Object.entries(RELATION_TABLES).map(([rel, table]) => [rel, state[table].filter((r) => r.customerId === customerId).length]),
    )

  const delegate = (table: Table) => ({
    findMany: async (args: { where: Where; include?: { _count?: unknown } }) => {
      hit(`${table}.findMany`)
      return state[table]
        .filter((r) => matches(r, args.where))
        .map((r) => (args.include?._count ? { ...r, _count: counts(r.id) } : { ...r }))
    },
    updateMany: async (args: { where: Where; data: Row }) => {
      hit(`${table}.updateMany`)
      let count = 0
      state[table] = state[table].map((r) => {
        if (!matches(r, args.where)) return r
        count += 1
        return { ...r, ...args.data }
      })
      return { count }
    },
    update: async (args: { where: Where; data: Row }) => {
      hit(`${table}.update`)
      const index = state[table].findIndex((r) => matches(r, args.where))
      if (index < 0) throw Object.assign(new Error("not found"), { code: "P2025" })
      state[table][index] = { ...state[table][index], ...args.data }
      return state[table][index]
    },
    deleteMany: async (args: { where: Where }) => {
      hit(`${table}.deleteMany`)
      const doomed = state[table].filter((r) => matches(r, args.where))
      if (table === "customer") {
        for (const fk of FK_TABLES) {
          if (state[fk].some((r) => doomed.some((d) => d.id === r.customerId))) {
            throw Object.assign(new Error("fk"), { code: "P2003" })
          }
        }
      }
      state[table] = state[table].filter((r) => !doomed.includes(r))
      return { count: doomed.length }
    },
    create: async (args: { data: Row }) => {
      hit(`${table}.create`)
      const row = { id: `${table}-${state[table].length + 1}`, ...args.data }
      state[table].push(row)
      return row
    },
  })

  const client = Object.fromEntries(TABLES.map((t) => [t, delegate(t)])) as Record<Table, ReturnType<typeof delegate>>
  const db = {
    ...client,
    $transaction: async <T,>(fn: (tx: typeof client) => Promise<T>) => {
      const snapshot = structuredClone(state)
      try {
        return await fn(client)
      } catch (error) {
        for (const t of TABLES) state[t] = snapshot[t]
        throw error
      }
    },
  }
  return { state, calls, db: db as unknown as Parameters<typeof mergeCustomers>[0] & Parameters<typeof getCustomerMergePreview>[0] }
}

// ---------------------------------------------------------------------------
// Sentetik veri
// ---------------------------------------------------------------------------

const WS = "ws-1"
const OTHER_WS = "ws-2"

function customer(id: string, partial: Record<string, unknown> = {}): Row {
  return {
    id,
    workshopId: WS,
    type: "corporate",
    firstName: null,
    lastName: null,
    fullName: null,
    companyName: "ABC OTO",
    contactName: null,
    phone: "5321234567",
    phone2: null,
    email: null,
    city: null,
    district: null,
    address: null,
    identityNumber: null,
    taxNumber: null,
    taxOffice: null,
    notes: null,
    riskNote: null,
    source: null,
    kvkkApprovedAt: null,
    tag: "standard",
    priceGroup: "standard",
    discountRate: 0,
    whatsappConsent: false,
    smsConsent: false,
    emailConsent: false,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...partial,
  }
}

function seed() {
  return {
    customer: [
      customer("keep", { email: "info@abcoto.example", createdAt: new Date("2026-01-01T00:00:00Z") }),
      customer("dup", {
        companyName: "ABCOTO",
        phone: "5329876543",
        email: "baska@abcoto.example",
        taxNumber: "1234567890",
        taxOffice: "Merkez",
        address: "Sanayi Sitesi 1. Blok",
        createdAt: new Date("2026-02-01T00:00:00Z"),
      }),
      customer("foreign", { workshopId: OTHER_WS }),
    ],
    vehicle: [
      { id: "v1", workshopId: WS, customerId: "keep" },
      { id: "v2", workshopId: WS, customerId: "dup" },
      { id: "v3", workshopId: WS, customerId: "dup" },
    ],
    vehicleIntakeForm: [
      { id: "i1", workshopId: WS, customerId: "keep", orderTotal: 100_000 },
      { id: "i2", workshopId: WS, customerId: "dup", orderTotal: 250_000 },
    ],
    quote: [{ id: "q1", workshopId: WS, customerId: "dup" }],
    appointment: [{ id: "a1", workshopId: WS, customerId: "dup" }],
    maintenanceReminder: [{ id: "r1", workshopId: WS, customerId: "dup" }],
    collectionPayment: [
      { id: "c1", workshopId: WS, customerId: "keep", amount: 40_000, status: "completed" },
      { id: "c2", workshopId: WS, customerId: "dup", amount: 60_000, status: "completed" },
    ],
    ocrLog: [{ id: "o1", workshopId: WS, customerId: "dup" }],
  } satisfies Partial<State>
}

const balanceOf = (state: State, customerId: string) => ({
  orderTotal: state.vehicleIntakeForm
    .filter((i) => i.customerId === customerId)
    .reduce((s, i) => s + (i.orderTotal as number), 0),
  paid: state.collectionPayment
    .filter((c) => c.customerId === customerId && c.status === "completed")
    .reduce((s, c) => s + (c.amount as number), 0),
  intakes: state.vehicleIntakeForm.filter((i) => i.customerId === customerId).length,
})

const run = (db: ReturnType<typeof createFakeDb>["db"], survivorId: string, duplicateIds: string[], workshopId = WS) =>
  mergeCustomers(db, { workshopId, actorUserId: "user-1", survivorId, duplicateIds })

// ---------------------------------------------------------------------------

describe("mergeCustomers (#1237)", () => {
  test("tüm ilişkiler ana kayda taşınır, kopya silinir", async () => {
    const { db, state } = createFakeDb(seed())
    const result = await run(db, "keep", ["dup"])
    expect(result).toEqual({
      ok: true,
      moved: { vehicles: 2, intakes: 1, quotes: 1, appointments: 1, reminders: 1, collections: 1, ocrLogs: 1 },
    })
    for (const table of [...FK_TABLES, "ocrLog"] as const) {
      expect(state[table].every((r) => r.customerId === "keep")).toBe(true)
    }
    expect(state.customer.map((c) => c.id).sort()).toEqual(["foreign", "keep"])
  })

  test("ana kaydın bakiye ve tahsilat toplamı iki kaydın toplamına eşit", async () => {
    const { db, state } = createFakeDb(seed())
    const before = [balanceOf(state, "keep"), balanceOf(state, "dup")]
    await run(db, "keep", ["dup"])
    const after = balanceOf(state, "keep")
    expect(after.orderTotal).toBe(before[0].orderTotal + before[1].orderTotal)
    expect(after.paid).toBe(before[0].paid + before[1].paid)
    expect(after.intakes).toBe(before[0].intakes + before[1].intakes)
  })

  test("yalnız boş alanlar doldurulur; farklı telefon ikinci telefona yazılır", async () => {
    const { db, state } = createFakeDb(seed())
    await run(db, "keep", ["dup"])
    const keep = state.customer.find((c) => c.id === "keep")!
    expect(keep.email).toBe("info@abcoto.example") // ana kayıt kazanır
    expect(keep.companyName).toBe("ABC OTO") // ad alanları taşınmaz
    expect(keep.taxNumber).toBe("1234567890")
    expect(keep.taxOffice).toBe("Merkez")
    expect(keep.address).toBe("Sanayi Sitesi 1. Blok")
    expect(keep.phone).toBe("5321234567")
    expect(keep.phone2).toBe("5329876543")
  })

  test("ana telefon boş dizeyse kopyanın telefonu ana telefona aynen yazılır", async () => {
    const data = seed()
    data.customer[0] = { ...data.customer[0], phone: "" }
    data.customer[1] = { ...data.customer[1], phone: "05329876543" }
    const { db, state } = createFakeDb(data)
    await run(db, "keep", ["dup"])
    const keep = state.customer.find((c) => c.id === "keep")!
    expect(keep.phone).toBe("05329876543") // biçim değiştirilmez
    expect(keep.phone2).toBeNull()
  })

  test("denetim anlık görüntüsüne TC kimlik no yazılmaz; değer ana kayda yine taşınır (KVKK)", async () => {
    const data = seed()
    data.customer[1] = { ...data.customer[1], identityNumber: "10000000146" }
    const { db, state } = createFakeDb(data)
    await run(db, "keep", ["dup"])
    expect(state.customer.find((c) => c.id === "keep")!.identityNumber).toBe("10000000146")
    const meta = JSON.parse(state.auditLog[0].metadataJson as string)
    expect(Object.keys(meta.merged[0].snapshot)).not.toContain("identityNumber")
    expect(state.auditLog[0].metadataJson as string).not.toContain("10000000146")
    expect(meta.merged[0].snapshot).toMatchObject({ id: "dup", taxNumber: "1234567890" })
    expect(SNAPSHOT_EXCLUDED_FIELDS).toContain("identityNumber")
  })

  test("AuditLog ana kayıtta customer_merged yazar", async () => {
    const { db, state } = createFakeDb(seed())
    await run(db, "keep", ["dup"])
    expect(state.auditLog).toHaveLength(1)
    const log = state.auditLog[0]
    expect(log).toMatchObject({
      workshopId: WS,
      actorUserId: "user-1",
      entityType: "Customer",
      entityId: "keep",
      action: "customer_merged",
    })
    const meta = JSON.parse(log.metadataJson as string)
    // Kopya kalıcı silindiği için tüm alanlarıyla saklanır.
    expect(meta.merged).toHaveLength(1)
    expect(meta.merged[0]).toMatchObject({ id: "dup", name: "ABCOTO" })
    expect(meta.merged[0].snapshot).toMatchObject({
      id: "dup",
      workshopId: WS,
      companyName: "ABCOTO",
      phone: "5329876543",
      email: "baska@abcoto.example",
      taxNumber: "1234567890",
      taxOffice: "Merkez",
      address: "Sanayi Sitesi 1. Blok",
      tag: "standard",
      priceGroup: "standard",
      discountRate: 0,
      whatsappConsent: false,
      smsConsent: false,
      emailConsent: false,
      kvkkApprovedAt: null,
      createdAt: "2026-02-01T00:00:00.000Z",
    })
    expect(meta.moved).toEqual({ vehicles: 2, intakes: 1, quotes: 1, appointments: 1, reminders: 1, collections: 1, ocrLogs: 1 })
    expect(meta.backfilled).toEqual(expect.arrayContaining(["phone2", "taxNumber", "taxOffice", "address"]))
    expect(meta.conflicts).toEqual(["email"])
  })

  test("başka atölyenin müşterisi reddedilir, hiçbir şey değişmez", async () => {
    const { db, state } = createFakeDb(seed())
    const before = structuredClone(state)
    expect(await run(db, "keep", ["foreign"])).toEqual({ ok: false, error: MERGE_ERRORS.notFound })
    expect(await run(db, "foreign", ["dup"])).toEqual({ ok: false, error: MERGE_ERRORS.notFound })
    // Oturumun atölyesi farklıysa kendi atölyesindeki kayıtlar da görünmez.
    expect(await run(db, "keep", ["dup"], OTHER_WS)).toEqual({ ok: false, error: MERGE_ERRORS.notFound })
    expect(state).toEqual(before)
  })

  test("müşteri kendisiyle birleştirilemez; boş seçim reddedilir", async () => {
    const { db, state, calls } = createFakeDb(seed())
    const before = structuredClone(state)
    expect(await run(db, "keep", ["keep"])).toEqual({ ok: false, error: MERGE_ERRORS.self })
    expect(await run(db, "keep", ["dup", "keep"])).toEqual({ ok: false, error: MERGE_ERRORS.self })
    expect(await run(db, "keep", [])).toEqual({ ok: false, error: MERGE_ERRORS.empty })
    expect(calls).toEqual([])
    expect(state).toEqual(before)
  })

  test("ara adımda hata olursa hiçbir şey değişmez", async () => {
    for (const failOn of ["quote.updateMany", "customer.update", "customer.deleteMany", "auditLog.create"]) {
      const { db, state } = createFakeDb(seed(), { failOn })
      const before = structuredClone(state)
      await expect(run(db, "keep", ["dup"])).rejects.toThrow(`boom: ${failOn}`)
      expect(state).toEqual(before)
    }
  })

  test("silme sırasında yabancı anahtar hatası anlaşılır mesaja çevrilir ve geri alınır", async () => {
    const { db, state } = createFakeDb(seed())
    // Taşımanın bilmediği yeni bir bağlantı: silme P2003 ile düşer.
    db.vehicle.updateMany = (async () => ({ count: 0 })) as unknown as typeof db.vehicle.updateMany
    const before = structuredClone(state)
    expect(await run(db, "keep", ["dup"])).toEqual({ ok: false, error: MERGE_ERRORS.changed })
    expect(state).toEqual(before)
  })

  test("birden çok kopya tek seferde birleşir", async () => {
    const data = seed()
    data.customer.push(customer("dup2", { companyName: "Abc Oto.", phone: "5321234567", city: "İstanbul", createdAt: new Date("2026-03-01T00:00:00Z") }))
    data.vehicle.push({ id: "v4", workshopId: WS, customerId: "dup2" })
    const { db, state } = createFakeDb(data)
    const result = await run(db, "keep", ["dup", "dup2", "dup"])
    expect(result.ok && result.moved.vehicles).toBe(3)
    expect(state.customer.map((c) => c.id).sort()).toEqual(["foreign", "keep"])
    expect(state.customer.find((c) => c.id === "keep")!.city).toBe("İstanbul")
    expect(JSON.parse(state.auditLog[0].metadataJson as string).merged.map((m: { id: string }) => m.id)).toEqual(["dup", "dup2"])
  })
})

describe("mergeCustomers vergi no tekil dizini (#1251)", () => {
  test("kopya, ana kayıt doldurulmadan ÖNCE silinir (dizin ertelenemez)", async () => {
    const { db, state, calls } = createFakeDb(seed())
    const result = await run(db, "keep", ["dup"])
    expect(result.ok).toBe(true)
    const deleteAt = calls.indexOf("customer.deleteMany")
    const updateAt = calls.indexOf("customer.update")
    expect(deleteAt).toBeGreaterThan(-1)
    expect(updateAt).toBeGreaterThan(deleteAt)
    expect(state.customer.find((c) => c.id === "keep")!.taxNumber).toBe("1234567890")
  })

  test("doldurmada dizin ihlali (yarış) anlaşılır mesaja çevrilir ve geri alınır", async () => {
    const { db, state } = createFakeDb(seed())
    db.customer.update = (async () => {
      throw {
        code: "P2002",
        meta: {
          modelName: "Customer",
          driverAdapterError: {
            cause: {
              originalMessage: 'duplicate key value violates unique constraint "Customer_workshopId_taxNumberDigits_key"',
              constraint: { fields: ['"workshopId"', 'regexp_replace("taxNumber"'] },
            },
          },
        },
      }
    }) as unknown as typeof db.customer.update
    const before = structuredClone(state)
    expect(await run(db, "keep", ["dup"])).toEqual({ ok: false, error: MERGE_ERRORS.changed })
    expect(state).toEqual(before)
  })
})

describe("getCustomerMergePreview", () => {
  test("taşınacak sayıları, dolacak ve çakışan alanları verir; hiçbir şey yazmaz", async () => {
    const { db, state, calls } = createFakeDb(seed())
    const before = structuredClone(state)
    const result = await getCustomerMergePreview(db, { workshopId: WS, survivorId: "keep", duplicateIds: ["dup"] })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.preview.survivor).toMatchObject({ id: "keep", label: "ABC OTO" })
    expect(result.preview.duplicates.map((d) => d.label)).toEqual(["ABCOTO"])
    expect(result.preview.totals).toEqual({ vehicles: 2, intakes: 1, quotes: 1, appointments: 1, reminders: 1, collections: 1 })
    expect(result.preview.conflicts).toEqual(["email"])
    expect(result.preview.backfilled).toEqual(expect.arrayContaining(["phone2", "taxNumber"]))
    expect(calls).toEqual(["customer.findMany"])
    expect(state).toEqual(before)
  })

  test("başka atölye ve kendisiyle birleştirme reddedilir", async () => {
    const { db } = createFakeDb(seed())
    expect(await getCustomerMergePreview(db, { workshopId: WS, survivorId: "keep", duplicateIds: ["foreign"] })).toEqual({
      ok: false,
      error: MERGE_ERRORS.notFound,
    })
    expect(await getCustomerMergePreview(db, { workshopId: WS, survivorId: "keep", duplicateIds: ["keep"] })).toEqual({
      ok: false,
      error: MERGE_ERRORS.self,
    })
  })
})

// ---------------------------------------------------------------------------

function fields(id: string, partial: Partial<MergeCustomerFields> = {}): MergeCustomerFields {
  return customer(id, partial) as unknown as MergeCustomerFields
}

describe("planCustomerMerge", () => {
  test("ana kaydın dolu alanı kazanır, boş alan en eski kopyadan dolar", () => {
    const plan = planCustomerMerge(fields("s", { email: "a@x.example" }), [
      fields("newer", { email: "b@x.example", city: "Ankara", createdAt: new Date("2026-05-01") }),
      fields("older", { city: "İzmir", createdAt: new Date("2026-02-01") }),
    ])
    expect(plan.backfill.email).toBeUndefined()
    expect(plan.backfill.city).toBe("İzmir")
    expect(plan.conflicts).toEqual(["email", "city"])
  })

  test("boşluk kırpılır; aynı değer çakışma sayılmaz", () => {
    const plan = planCustomerMerge(fields("s", { taxOffice: "Merkez" }), [fields("d", { taxOffice: " Merkez ", notes: "  not  " })])
    expect(plan.conflicts).toEqual([])
    expect(plan.backfill.notes).toBe("not")
  })

  test("aynı telefon taşınmaz; farklı telefon boş ikinci telefona yazılır", () => {
    expect(planCustomerMerge(fields("s"), [fields("d")]).backfill.phone2).toBeUndefined()
    expect(planCustomerMerge(fields("s"), [fields("d", { phone: "5320000000" })]).backfill.phone2).toBe("5320000000")
  })

  test("boş dize ya da yalnız boşluk olan ana telefon boş sayılır; kopyanın telefonu ana telefona yazılır", () => {
    for (const empty of ["", "   "]) {
      const plan = planCustomerMerge(fields("s", { phone: empty }), [fields("d", { phone: "5320000000" })])
      expect(plan.backfill.phone).toBe("5320000000")
      expect(plan.backfill.phone2).toBeUndefined()
      expect(plan.conflicts).toEqual([])
    }
  })

  test("ana telefon boşken ikinci kopyanın farklı telefonu ikinci telefona gider", () => {
    const plan = planCustomerMerge(fields("s", { phone: "" }), [
      fields("d1", { phone: "5320000000", createdAt: new Date("2026-02-01") }),
      fields("d2", { phone: "5329999999", createdAt: new Date("2026-03-01") }),
    ])
    expect(plan.backfill.phone).toBe("5320000000")
    expect(plan.backfill.phone2).toBe("5329999999")
  })

  test("telefon aynen kopyalanır; biçim farkı aynı numara sayılır", () => {
    expect(planCustomerMerge(fields("s"), [fields("d", { phone: "0532 000 00 00" })]).backfill.phone2).toBe("0532 000 00 00")
    const same = planCustomerMerge(fields("s", { phone2: "5320000000" }), [fields("d", { phone: "05320000000", phone2: "0532 000 00 00" })])
    expect(same.backfill).toEqual({})
    expect(same.conflicts).toEqual([])
  })

  test("boş dize olan diğer alanlar da boş sayılır ve doldurulur", () => {
    const plan = planCustomerMerge(fields("s", { email: "", city: "  ", phone2: "" }), [
      fields("d", { email: "b@x.example", city: "Bursa", phone2: "5321111111" }),
    ])
    expect(plan.backfill).toMatchObject({ email: "b@x.example", city: "Bursa", phone2: "5321111111" })
    expect(plan.conflicts).toEqual([])
  })

  test("ikinci telefon doluysa farklı telefon çakışma olur", () => {
    const plan = planCustomerMerge(fields("s", { phone2: "5321111111" }), [fields("d", { phone: "5320000000" })])
    expect(plan.backfill.phone2).toBeUndefined()
    expect(plan.conflicts).toEqual(["phone"])
  })

  test("kopyanın ikinci telefonu ana telefonla aynıysa yok sayılır", () => {
    const plan = planCustomerMerge(fields("s"), [fields("d", { phone: "5321234567", phone2: "5321234567" })])
    expect(plan.backfill).toEqual({})
    expect(plan.conflicts).toEqual([])
  })

  test("KVKK tarihi doldurulur ama çakışma raporlanmaz", () => {
    const date = new Date("2026-04-01T10:00:00Z")
    expect(planCustomerMerge(fields("s"), [fields("d", { kvkkApprovedAt: date })]).backfill.kvkkApprovedAt).toEqual(date)
    const both = planCustomerMerge(fields("s", { kvkkApprovedAt: new Date("2026-01-01") }), [fields("d", { kvkkApprovedAt: date })])
    expect(both.conflicts).toEqual([])
    expect(both.backfill).toEqual({})
  })

  test("etiket, fiyat grubu, indirim: kopyada varsayılan dışı ve farklıysa çakışma; ana kayıt korunur", () => {
    const plan = planCustomerMerge(fields("s"), [
      fields("d", { tag: "vip", priceGroup: "fleet", discountRate: 1500 } as Partial<MergeCustomerFields>),
    ])
    expect(plan.conflicts).toEqual(["tag", "priceGroup", "discountRate"])
    expect(plan.backfill).toEqual({})
  })

  test("kopyada varsayılan ya da boş ayar ve aynı ayar çakışma sayılmaz", () => {
    const same = { tag: "vip", priceGroup: "fleet", discountRate: 1500 } as Partial<MergeCustomerFields>
    expect(planCustomerMerge(fields("s", same), [fields("d", same)]).conflicts).toEqual([])
    expect(
      planCustomerMerge(fields("s", same), [
        fields("d", { tag: null, priceGroup: "standard", discountRate: null } as Partial<MergeCustomerFields>),
      ]).conflicts,
    ).toEqual([])
  })

  test("iletişim izni yalnız kopyada verilmişse çakışma olur", () => {
    expect(
      planCustomerMerge(fields("s"), [fields("d", { whatsappConsent: true, smsConsent: true, emailConsent: true })]).conflicts,
    ).toEqual(["whatsappConsent", "smsConsent", "emailConsent"])
    expect(planCustomerMerge(fields("s", { smsConsent: true }), [fields("d", { smsConsent: false })]).conflicts).toEqual([])
    expect(planCustomerMerge(fields("s", { smsConsent: true }), [fields("d", { smsConsent: true })]).conflicts).toEqual([])
  })
})

// Kopyayı silmeden önce `customerId` taşıyan her satır ana kayda geçmeli. Şemaya
// bu kolonla yeni bir model eklenip taşıma listesine eklenmezse birleştirme ya
// FK hatasıyla düşer ya da satırı silinmiş bir müşteriye bağlı bırakır.
test("şemada customerId taşıyan her model birleştirmede taşınır", () => {
  const schema = readFileSync(join(import.meta.dir, "..", "..", "..", "prisma", "schema.prisma"), "utf8")
  const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
    .filter(([, , body]) => /^\s+customerId\s/m.test(body))
    .map(([, name]) => name)
    .sort()
  expect(models.length).toBeGreaterThanOrEqual(7)
  expect([...CUSTOMER_LINKED_MODELS].sort()).toEqual(models)
})

// rbac-coverage yalnız actions.ts içinde doğrudan `.update(` gibi yazımları
// görür; birleştirme yazımı lib'e devredildiği için kapıyı burada sabitliyoruz.
test("mergeCustomersAction records.manage yetki kapısından geçer", () => {
  const source = readFileSync(join(import.meta.dir, "..", "..", "app", "(app)", "customers", "actions.ts"), "utf8")
  const block = source.split("\nexport async function ").find((b) => b.startsWith("mergeCustomersAction("))
  expect(block).toBeDefined()
  expect(block).toContain('requireWritableWorkshop("records.manage")')
  expect(block).toContain("workshopId: user.workshopId")
})

test("getCustomerMergePreviewAction da records.manage ister", () => {
  const source = readFileSync(join(import.meta.dir, "..", "..", "app", "(app)", "customers", "actions.ts"), "utf8")
  const block = source.split("\nexport async function ").find((b) => b.startsWith("getCustomerMergePreviewAction("))
  expect(block).toBeDefined()
  expect(block).toContain('actorCan(user, "records.manage")')
  expect(block).toContain("workshopId: user.workshopId")
})
