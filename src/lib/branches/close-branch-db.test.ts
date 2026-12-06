import { beforeEach, describe, expect, mock, test } from "bun:test"

/**
 * #1176 — `closeBranchTx` ve `getBranchCloseOverview` davranışı. DB'siz:
 * `@/lib/db` bellek-içi taklit edilir (kendi test dosyası yok); kilit
 * yardımcısı, `resolveBillingAccount`, hak hesabı ve kullanıcı planı GERÇEK koşar.
 */

/** `server-only` bun test çözümünde yok — bkz. src/lib/technician/notifications.test.ts. */
mock.module("server-only", () => ({}))

type W = {
  id: string
  name: string
  city: string
  organizationId: string | null
  kind: "customer"
  createdAt: Date
  closedAt: Date | null
  extraBranchSlots: number
  paidBranchSlots: number
  addons: string[]
  addonCancellations: unknown
  subscriptionStatus: string
}
type U = {
  id: string
  workshopId: string
  username: string | null
  isActive: boolean
  role: string
  teamId?: string | null
  technicianId?: string | null
  team?: { workshopId: string } | null
  technician?: { workshopId: string } | null
}

const b1Links = {
  teamId: "t-b1",
  team: { workshopId: "b1" },
  technicianId: "tech-b1",
  technician: { workshopId: "b1" },
}
type M = { id: string; userId: string; workshopId: string; role: string; isActive: boolean; createdAt: Date }
type I = { id: string; workshopId: string; status: string }
type Counts = {
  inService: number
  openAppointments: number
  unpaidOrders: number
  stockItems: number
  openProcurementOrders: number
  openDepotOrders: number
}

let workshops: W[] = []
let users: U[] = []
let memberships: M[] = []
let invites: I[] = []
let counts: Record<string, Partial<Counts>> = {}
/** Kilitler ve yazımlar tek sırada: kilit sırası ve "yazım yok" iddiaları buradan okunur. */
let ops: string[] = []
let audits: { workshopId: string; action: string; meta: Record<string, unknown> }[] = []
/** Açık sipariş sayımlarının (#1200) `where`'i — kiracı ve durum filtresi buradan doğrulanır. */
let orderWheres: { model: string; where: unknown }[] = []

type IdFilter = string | { in?: string[]; not?: string } | undefined
function matchId(value: string, filter: IdFilter): boolean {
  if (filter === undefined) return true
  if (typeof filter === "string") return value === filter
  if (filter.in && !filter.in.includes(value)) return false
  if (filter.not !== undefined && value === filter.not) return false
  return true
}
const isOpen = (workshopId: string) => workshops.find((w) => w.id === workshopId)?.closedAt == null

function grouped(where: { workshopId: { in: string[] } }, key: keyof Counts) {
  return where.workshopId.in
    .map((workshopId) => ({ workshopId, _count: { _all: counts[workshopId]?.[key] ?? 0 } }))
    .filter((row) => row._count._all > 0)
}

const db = {
  $queryRaw: async (_s: TemplateStringsArray, arg: unknown) => {
    if (typeof arg === "string") ops.push(`lock:account:${arg}`)
    else ops.push(`lock:branches:${(arg as { values: string[] }).values.join(",")}`)
    return []
  },
  workshop: {
    findMany: async ({
      where,
    }: {
      where: { organizationId: string; kind: string; closedAt?: null; id?: IdFilter }
    }) =>
      workshops
        .filter(
          (w) =>
            w.organizationId === where.organizationId &&
            w.kind === where.kind &&
            (where.closedAt !== null || w.closedAt == null) &&
            matchId(w.id, where.id),
        )
        .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    findFirst: async ({ where }: { where: { id: string; organizationId: string; kind: string } }) =>
      workshops.find(
        (w) => w.id === where.id && w.organizationId === where.organizationId && w.kind === where.kind,
      ) ?? null,
    findUnique: async ({ where }: { where: { id: string } }) => workshops.find((w) => w.id === where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Partial<W> }) => {
      ops.push(`write:workshop.update:${where.id}`)
      Object.assign(workshops.find((w) => w.id === where.id) as W, data)
    },
  },
  serviceOrder: {
    groupBy: async ({ where }: { where: { workshopId: { in: string[] }; status: unknown } }) =>
      grouped(where, where.status === "delivered" ? "unpaidOrders" : "inService"),
  },
  appointment: {
    groupBy: async ({ where }: { where: { workshopId: { in: string[] } } }) => grouped(where, "openAppointments"),
  },
  partStockItem: {
    groupBy: async ({ where }: { where: { workshopId: { in: string[] } } }) => grouped(where, "stockItems"),
  },
  externalProcurementOrder: {
    groupBy: async ({ where }: { where: { workshopId: { in: string[] } } }) => {
      orderWheres.push({ model: "externalProcurementOrder", where })
      return grouped(where, "openProcurementOrders")
    },
  },
  bakimxOrder: {
    groupBy: async ({ where }: { where: { workshopId: { in: string[] } } }) => {
      orderWheres.push({ model: "bakimxOrder", where })
      return grouped(where, "openDepotOrders")
    },
  },
  user: {
    findMany: async ({
      where,
    }: {
      where: {
        workshopId: IdFilter
        isActive?: boolean
        id?: IdFilter
        OR?: { team?: { workshopId: string }; technician?: { workshopId: string } }[]
      }
    }) =>
      users.filter(
        (u) =>
          matchId(u.workshopId, where.workshopId) &&
          (!where.OR ||
            where.OR.some(
              (c) =>
                (c.team && u.team?.workshopId === c.team.workshopId) ||
                (c.technician && u.technician?.workshopId === c.technician.workshopId),
            )) &&
          (where.isActive === undefined || u.isActive === where.isActive) &&
          matchId(u.id, where.id),
      ),
    update: async ({ where, data }: { where: { id: string }; data: Partial<U> }) => {
      ops.push(`write:user.update:${where.id}`)
      Object.assign(users.find((u) => u.id === where.id) as U, data)
    },
    updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: Partial<U> }) => {
      ops.push(`write:user.updateMany:${where.id.in.join(",")}`)
      for (const u of users) if (where.id.in.includes(u.id)) Object.assign(u, data)
    },
  },
  workshopMembership: {
    findMany: async ({
      where,
    }: {
      where: { workshopId?: IdFilter; userId?: IdFilter; isActive: boolean; workshop?: { closedAt: null } }
    }) =>
      memberships.filter(
        (m) =>
          matchId(m.workshopId, where.workshopId) &&
          matchId(m.userId, where.userId) &&
          m.isActive === where.isActive &&
          (!where.workshop || isOpen(m.workshopId)),
      ),
    updateMany: async ({ where, data }: { where: { workshopId: string; isActive: boolean }; data: Partial<M> }) => {
      ops.push(`write:membership.updateMany:${where.workshopId}`)
      for (const m of memberships) {
        if (m.workshopId === where.workshopId && m.isActive === where.isActive) Object.assign(m, data)
      }
    },
  },
  invite: {
    findMany: async ({ where }: { where: { workshopId: string; status: string } }) =>
      invites.filter((i) => i.workshopId === where.workshopId && i.status === where.status),
    updateMany: async ({ where, data }: { where: { workshopId: string; status: string }; data: Partial<I> }) => {
      ops.push(`write:invite.updateMany:${where.workshopId}`)
      for (const i of invites) {
        if (i.workshopId === where.workshopId && i.status === where.status) Object.assign(i, data)
      }
    },
  },
  auditLog: {
    create: async ({ data }: { data: { workshopId: string; action: string; metadataJson: string } }) => {
      ops.push(`write:auditLog.create:${data.action}`)
      audits.push({
        workshopId: data.workshopId,
        action: data.action,
        meta: JSON.parse(data.metadataJson) as Record<string, unknown>,
      })
    },
  },
}

mock.module("@/lib/db", () => ({ prisma: db }))

const { closeBranchTx, getBranchCloseOverview } = await import("./close-branch-db")
const { resolveBillingAccount } = await import("@/lib/billing/account")

const now = new Date("2026-11-30T09:00:00Z")
const at = (n: number) => new Date(Date.UTC(2026, 0, n))

function ws(id: string, name: string, createdAt: Date, over: Partial<W> = {}): W {
  return {
    id,
    name,
    city: "İstanbul",
    organizationId: "org",
    kind: "customer",
    createdAt,
    closedAt: null,
    extraBranchSlots: 0,
    paidBranchSlots: 0,
    addons: [],
    addonCancellations: null,
    subscriptionStatus: "active",
    ...over,
  }
}
const member = (id: string, userId: string, workshopId: string, role = "staff", createdAt = at(5)): M => ({
  id,
  userId,
  workshopId,
  role,
  isActive: true,
  createdAt,
})

beforeEach(() => {
  workshops = [
    ws("acc", "Merkez", at(1), { extraBranchSlots: 3, paidBranchSlots: 3 }),
    ws("b1", "Kadıköy", at(2)),
    ws("b2", "Beşiktaş", at(3)),
    // Önceden kapatılmış şube: kullanılan haktan sayılmaz.
    ws("bx", "Eski Şube", at(4), { closedAt: at(20) }),
    ws("foreign", "Başka Kuruluş", at(1), { organizationId: "other-org" }),
  ]
  users = [
    { id: "owner", workshopId: "acc", username: null, isActive: true, role: "owner" },
    // Ev atölyesi b1, b2'de de üyeliği var: b2'ye taşınır.
    { id: "u-move", workshopId: "b1", username: null, isActive: true, role: "staff", ...b1Links },
    // Yalnız b1'de: pasiflenir.
    { id: "u-only", workshopId: "b1", username: null, isActive: true, role: "staff", ...b1Links },
    // Kullanıcı adıyla giren usta: başka üyeliği olsa da pasiflenir.
    { id: "u-usta", workshopId: "b1", username: "ahmet", isActive: true, role: "technician", ...b1Links },
    // Zaten pasif: dokunulmaz.
    { id: "u-pasif", workshopId: "b1", username: null, isActive: false, role: "staff" },
    // Ev atölyesi ana şube, b1'de üye: yalnız üyeliği kapanır.
    { id: "u-guest", workshopId: "acc", username: null, isActive: true, role: "staff" },
  ]
  memberships = [
    member("m-owner-acc", "owner", "acc", "owner"),
    member("m-owner-b1", "owner", "b1", "owner"),
    member("m-move-b1", "u-move", "b1"),
    member("m-move-b2", "u-move", "b2", "manager"),
    member("m-only-b1", "u-only", "b1"),
    member("m-usta-b1", "u-usta", "b1", "technician"),
    member("m-usta-acc", "u-usta", "acc", "technician"),
    member("m-guest-acc", "u-guest", "acc"),
    member("m-guest-b1", "u-guest", "b1"),
    // Kapalı şubedeki üyelik taşıma hedefi olamaz.
    member("m-only-bx", "u-only", "bx"),
  ]
  invites = [
    { id: "i-b1", workshopId: "b1", status: "pending" },
    { id: "i-b1-accepted", workshopId: "b1", status: "accepted" },
    { id: "i-b2", workshopId: "b2", status: "pending" },
  ]
  counts = { b1: { unpaidOrders: 2, stockItems: 7 } }
  ops = []
  audits = []
  orderWheres = []
})

function close(branchId: string) {
  return closeBranchTx(db as never, {
    actorUserId: "owner",
    actorRole: "owner",
    impersonating: false,
    session: { workshopId: "acc", organizationId: "org" },
    branchId,
    now,
  })
}

const writes = () => ops.filter((op) => op.startsWith("write:"))

describe("closeBranchTx", () => {
  test("taşınan kullanıcının kapanan şubeye ait ekip ve personel bağı temizlenir (#1504)", async () => {
    await close("b1")
    const user = (id: string) => users.find((u) => u.id === id) as U
    expect(user("u-move").teamId).toBeNull()
    expect(user("u-move").technicianId).toBeNull()
    expect(user("u-only").teamId).toBe("t-b1")
    expect(user("u-only").technicianId).toBe("tech-b1")
    expect(user("u-usta").teamId).toBe("t-b1")
    expect(user("u-usta").technicianId).toBe("tech-b1")
    expect(audits[0].meta.repointedUsers).toEqual([
      { userId: "u-move", workshopId: "b2", role: "manager", clearedTeamId: "t-b1", clearedTechnicianId: "tech-b1" },
    ])
    expect(audits[0].meta.clearedLinks).toEqual([])
  })

  test("başka atölyeye geçmiş kullanıcının kapanan şube bağı temizlenir, ana şube bağı kalır (#1504)", async () => {
    users.push(
      { id: "u-away", workshopId: "acc", username: null, isActive: true, role: "staff", ...b1Links },
      {
        id: "u-mixed",
        workshopId: "acc",
        username: null,
        isActive: true,
        role: "manager",
        teamId: "t-acc",
        team: { workshopId: "acc" },
        technicianId: "tech-b1",
        technician: { workshopId: "b1" },
      },
      {
        id: "u-home",
        workshopId: "acc",
        username: null,
        isActive: true,
        role: "staff",
        teamId: "t-acc",
        team: { workshopId: "acc" },
      },
    )
    await close("b1")
    const user = (id: string) => users.find((u) => u.id === id) as U
    expect(user("u-away")).toMatchObject({ workshopId: "acc", role: "staff", isActive: true, teamId: null, technicianId: null })
    expect(user("u-mixed")).toMatchObject({ workshopId: "acc", role: "manager", teamId: "t-acc", technicianId: null })
    expect(user("u-home")).toMatchObject({ teamId: "t-acc" })
    expect(ops).not.toContain("write:user.update:u-home")
    expect(audits[0].meta.clearedLinks).toEqual([
      { userId: "u-away", clearedTeamId: "t-b1", clearedTechnicianId: "tech-b1" },
      { userId: "u-mixed", clearedTechnicianId: "tech-b1" },
    ])
  })

  test("başka atölyedeki ekip ve personel bağına dokunulmaz (#1504)", async () => {
    Object.assign(users.find((u) => u.id === "u-move") as U, {
      team: { workshopId: "b2" },
      technician: { workshopId: "b2" },
    })
    await close("b1")
    const moved = users.find((u) => u.id === "u-move") as U
    expect(moved.teamId).toBe("t-b1")
    expect(moved.technicianId).toBe("tech-b1")
    expect(audits[0].meta.repointedUsers).toEqual([{ userId: "u-move", workshopId: "b2", role: "manager" }])
  })

  test("başarı: önce hesap sonra şube kilitlenir, sonra yazılır (#1127)", async () => {
    const res = await close("b1")
    expect(res.ok).toBe(true)
    expect(ops.slice(0, 2)).toEqual(["lock:account:acc", "lock:branches:b1"])
    expect(ops.indexOf("lock:branches:b1")).toBeLessThan(ops.findIndex((op) => op.startsWith("write:")))
  })

  test("başarı: şube kapanır, üyelikler/davetler kapanır, kullanıcılar taşınır ya da pasiflenir, denetim yazılır", async () => {
    const res = await close("b1")
    expect(res).toEqual({ ok: true, branchName: "Kadıköy", usedAfter: 1, limit: 3 })

    expect(workshops.find((w) => w.id === "b1")?.closedAt).toEqual(now)
    expect(memberships.filter((m) => m.workshopId === "b1").every((m) => !m.isActive)).toBe(true)
    expect(memberships.filter((m) => m.workshopId !== "b1").every((m) => m.isActive)).toBe(true)
    expect(invites.map((i) => [i.id, i.status])).toEqual([
      ["i-b1", "revoked"],
      ["i-b1-accepted", "accepted"],
      ["i-b2", "pending"],
    ])

    const user = (id: string) => users.find((u) => u.id === id) as U
    expect(user("u-move")).toMatchObject({ workshopId: "b2", role: "manager", isActive: true })
    expect(user("u-only").isActive).toBe(false)
    expect(user("u-usta").isActive).toBe(false)
    expect(user("u-guest")).toMatchObject({ workshopId: "acc", isActive: true })
    expect(user("owner")).toMatchObject({ workshopId: "acc", isActive: true })
    expect(ops).not.toContain("write:user.update:u-pasif")

    expect(audits).toHaveLength(1)
    const [audit] = audits
    expect(audit.workshopId).toBe("acc")
    expect(audit.action).toBe("branch_closed")
    expect(audit.meta).toMatchObject({
      branchId: "b1",
      branchName: "Kadıköy",
      usedBefore: 2,
      usedAfter: 1,
      deactivatedUserIds: ["u-only", "u-usta"],
      repointedUsers: [{ userId: "u-move", workshopId: "b2", role: "manager" }],
      clearedLinks: [],
      revokedInviteIds: ["i-b1"],
      warnings: { unpaidOrders: 2, stockItems: 7, lockedOutUsers: 2, openProcurementOrders: 0, openDepotOrders: 0 },
    })
    expect(audit.meta.deactivatedMembershipIds).toEqual([
      "m-owner-b1",
      "m-move-b1",
      "m-only-b1",
      "m-usta-b1",
      "m-guest-b1",
    ])
  })

  test("açık GetirBakım / depo siparişi kapatmayı engellemez; sayılar denetim uyarısına yazılır (#1200)", async () => {
    counts.b1 = { openProcurementOrders: 2, openDepotOrders: 1 }
    const res = await close("b1")
    expect(res.ok).toBe(true)
    expect(workshops.find((w) => w.id === "b1")?.closedAt).toEqual(now)
    expect(audits).toHaveLength(1)
    expect(audits[0]?.meta.warnings).toMatchObject({ openProcurementOrders: 2, openDepotOrders: 1 })
    // Sayım kilitten sonra, yalnız kapatılan şube için yapılır.
    expect(orderWheres.map((w) => w.model).sort()).toEqual(["bakimxOrder", "externalProcurementOrder"])
    for (const { where } of orderWheres) {
      expect(where).toMatchObject({ workshopId: { in: ["b1"] } })
    }
  })

  test("usedAfter = usedBefore - 1; kapalı şube iki tarafta da sayılmaz", async () => {
    const res = await close("b1")
    const meta = audits[0]?.meta
    expect(res.ok && res.usedAfter).toBe(1)
    expect(meta?.usedAfter).toBe((meta?.usedBefore as number) - 1)
  })

  test("serviste iş emri varsa hiçbir şey yazılmaz", async () => {
    counts.b1 = { inService: 1 }
    const res = await close("b1")
    expect(res).toMatchObject({ ok: false, reason: "in_service" })
    expect(ops).toEqual(["lock:account:acc", "lock:branches:b1"])
    expect(writes()).toEqual([])
  })

  test("açık randevu varsa hiçbir şey yazılmaz", async () => {
    counts.b1 = { openAppointments: 3 }
    const res = await close("b1")
    expect(res).toMatchObject({ ok: false, reason: "open_appointments" })
    expect(writes()).toEqual([])
  })

  test("zaten kapalı şube: already_closed, yazım yok", async () => {
    const res = await close("bx")
    expect(res).toMatchObject({ ok: false, reason: "already_closed" })
    expect(writes()).toEqual([])
  })

  test("başka kuruluşun şubesi: not_found, yalnız hesap kilitlenir, yazım yok", async () => {
    const res = await close("foreign")
    expect(res).toMatchObject({ ok: false, reason: "not_found" })
    expect(ops).toEqual(["lock:account:acc"])
    expect(workshops.find((w) => w.id === "foreign")?.closedAt).toBeNull()
  })

  test("olmayan şube: not_found, yazım yok", async () => {
    const res = await close("yok")
    expect(res).toMatchObject({ ok: false, reason: "not_found" })
    expect(writes()).toEqual([])
  })

  test("ana şube kapatılamaz", async () => {
    const res = await close("acc")
    expect(res).toMatchObject({ ok: false, reason: "is_account" })
    expect(writes()).toEqual([])
  })
})

describe("resolveBillingAccount — kapalı şube", () => {
  test("openWorkshopIds kapalı şubeyi dışarıda bırakır, workshopIds tutar", async () => {
    const account = await resolveBillingAccount({ id: "acc", organizationId: "org" }, db as never)
    expect(account.accountWorkshopId).toBe("acc")
    expect([...account.workshopIds].sort()).toEqual(["acc", "b1", "b2", "bx"])
    expect([...account.openWorkshopIds].sort()).toEqual(["acc", "b1", "b2"])
  })
})

describe("getBranchCloseOverview", () => {
  test("açık şubeler, ana şube ve kapalı şube hariç; kullanıcı uyarısı yalnız giriş yapamayacakları sayar", async () => {
    const rows = await getBranchCloseOverview({ id: "acc", organizationId: "org" }, "owner", now)
    expect(rows?.map((r) => r.id)).toEqual(["b2", "b1"])
    const b1 = rows?.find((r) => r.id === "b1")
    // u-only + u-usta; u-move b2'ye taşınır, u-guest ve sahip ana şubede kalır.
    expect(b1?.warnings).toEqual({
      unpaidOrders: 2,
      stockItems: 7,
      lockedOutUsers: 2,
      openProcurementOrders: 0,
      openDepotOrders: 0,
    })
    expect(rows?.find((r) => r.id === "b2")?.warnings.lockedOutUsers).toBe(0)
  })

  test("açık sipariş sayıları şube başına döner, şubeler arasında sızmaz (#1200)", async () => {
    counts = { b1: { openProcurementOrders: 3 }, b2: { openDepotOrders: 2 } }
    const rows = await getBranchCloseOverview({ id: "acc", organizationId: "org" }, "owner", now)
    const b1 = rows?.find((r) => r.id === "b1")
    const b2 = rows?.find((r) => r.id === "b2")
    expect(b1?.warnings).toMatchObject({ openProcurementOrders: 3, openDepotOrders: 0 })
    expect(b2?.warnings).toMatchObject({ openProcurementOrders: 0, openDepotOrders: 2 })
    // Kapatmayı engellemez: engel sayıları sıfır kalır.
    expect(b1?.blockers).toEqual({ inService: 0, openAppointments: 0 })
    expect(b2?.blockers).toEqual({ inService: 0, openAppointments: 0 })

    const procurement = orderWheres.find((w) => w.model === "externalProcurementOrder")?.where
    const depot = orderWheres.find((w) => w.model === "bakimxOrder")?.where
    expect(procurement).toEqual({
      workshopId: { in: ["b2", "b1"] },
      partnerStatus: { in: ["INITIATING", "REQUESTED", "CONFIRMED", "SHIPPED"] },
    })
    expect(depot).toEqual({ workshopId: { in: ["b2", "b1"] }, status: { in: ["requested", "confirmed"] } })
  })

  test("işlemi yapan kullanıcı uyarı sayısına girmez", async () => {
    const rows = await getBranchCloseOverview({ id: "acc", organizationId: "org" }, "u-only", now)
    expect(rows?.find((r) => r.id === "b1")?.warnings.lockedOutUsers).toBe(1)
  })

  test("şube oturumundan çağrılırsa null", async () => {
    expect(await getBranchCloseOverview({ id: "b1", organizationId: "org" }, "owner", now)).toBeNull()
  })

  test("son açık şube kapandıysa boş liste (bölüm yerinde kalır)", async () => {
    for (const w of workshops) if (w.id === "b1" || w.id === "b2") w.closedAt = at(25)
    expect(await getBranchCloseOverview({ id: "acc", organizationId: "org" }, "owner", now)).toEqual([])
  })

  test("hiç şubesi olmamış hesap: null", async () => {
    workshops = [ws("solo", "Tek", at(1), { organizationId: "solo-org" })]
    expect(await getBranchCloseOverview({ id: "solo", organizationId: "solo-org" }, "owner", now)).toBeNull()
  })
})
