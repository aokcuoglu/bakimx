import { beforeEach, describe, expect, mock, test } from "bun:test"

/**
 * #1191 — `reopenBranchTx` ve `getBranchReopenPreview` davranışı. DB'siz:
 * yalnız `@/lib/db` (kendi test dosyası yok) ve `server-only` taklit edilir; kilit
 * yardımcısı, `resolveBillingAccount` ve hak hesabı GERÇEK koşar.
 */
mock.module("server-only", () => ({}))

type W = {
  id: string
  name: string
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
  isActive: boolean
  role?: string
  username?: string | null
  teamId?: string | null
  technicianId?: string | null
}
type T = { id: string; workshopId: string }
type M = { id: string; userId: string; workshopId: string; role: string; isActive: boolean }
type A = { id: string; workshopId: string; entityId: string; action: string; metadataJson: string | null; createdAt: Date }

let workshops: W[] = []
let users: U[] = []
let memberships: M[] = []
let audits: A[] = []
let teams: T[] = []
let technicians: T[] = []
let ops: string[] = []
let beforeUserWrite: ((id: string, data: Partial<U>) => void) | null = null

type IdFilter = string | { in?: string[] } | undefined
const matchId = (value: string, f: IdFilter) => f === undefined || (typeof f === "string" ? value === f : !f.in || f.in.includes(value))
type UserWhere = {
  id?: IdFilter
  workshopId?: string | { in: string[] }
  isActive?: boolean
  teamId?: null
  technicianId?: null
}
const matchUser = (u: U, w: UserWhere) =>
  matchId(u.id, w.id) &&
  (w.workshopId === undefined ||
    (typeof w.workshopId === "string" ? u.workshopId === w.workshopId : w.workshopId.in.includes(u.workshopId))) &&
  (w.isActive === undefined || u.isActive === w.isActive) &&
  (w.teamId === undefined || (u.teamId ?? null) === null) &&
  (w.technicianId === undefined || (u.technicianId ?? null) === null)
const userActive = (id: string) => users.find((u) => u.id === id)?.isActive === true

const db = {
  $queryRaw: async (_s: TemplateStringsArray, arg: unknown) => {
    ops.push(typeof arg === "string" ? `lock:account:${arg}` : `lock:branches:${(arg as { values: string[] }).values.join(",")}`)
    return []
  },
  workshop: {
    findMany: async ({ where }: { where: { organizationId: string; kind: string } }) => {
      ops.push("read:workshop.findMany")
      return workshops.filter((w) => w.organizationId === where.organizationId && w.kind === where.kind)
    },
    findFirst: async ({ where }: { where: { id: string; kind: string; closedAt?: unknown } }) =>
      workshops.find(
        (w) => w.id === where.id && w.kind === where.kind && (where.closedAt === undefined || w.closedAt != null),
      ) ?? null,
    findUnique: async ({ where }: { where: { id: string } }) => workshops.find((w) => w.id === where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Partial<W> }) => {
      ops.push(`write:workshop.update:${where.id}`)
      Object.assign(workshops.find((w) => w.id === where.id) as W, data)
    },
  },
  workshopMembership: {
    findMany: async ({
      where,
    }: {
      where: {
        id?: IdFilter
        userId?: IdFilter
        workshopId: string
        role?: string
        isActive?: boolean
        OR?: { isActive?: boolean; id?: IdFilter }[]
      }
    }) =>
      memberships.filter(
        (m) =>
          matchId(m.id, where.id) &&
          matchId(m.userId, where.userId) &&
          m.workshopId === where.workshopId &&
          (where.role === undefined || m.role === where.role) &&
          (where.isActive === undefined || m.isActive === where.isActive) &&
          (where.OR === undefined ||
            where.OR.some((c) => (c.isActive !== undefined ? m.isActive === c.isActive : matchId(m.id, c.id)))) &&
          (where.role === undefined || userActive(m.userId)),
      ),
    count: async ({ where }: { where: { id?: IdFilter; workshopId: string; role?: string; isActive: boolean } }) =>
      memberships.filter(
        (m) =>
          matchId(m.id, where.id) &&
          m.workshopId === where.workshopId &&
          (where.role === undefined || (m.role === where.role && userActive(m.userId))) &&
          m.isActive === where.isActive,
      ).length,
    upsert: async ({
      where,
      create,
      update,
    }: {
      where: { userId_workshopId: { userId: string; workshopId: string } }
      create: M
      update: Partial<M>
    }) => {
      const { userId, workshopId } = where.userId_workshopId
      ops.push(`write:membership.upsert:${userId}:${workshopId}`)
      const row = memberships.find((m) => m.userId === userId && m.workshopId === workshopId)
      if (row) Object.assign(row, update)
      else memberships.push({ ...create, id: `new-${userId}-${workshopId}` })
    },
    updateMany: async ({ where, data }: { where: { id: { in: string[] }; workshopId: string; isActive: boolean }; data: Partial<M> }) => {
      ops.push(`write:membership.updateMany:${where.id.in.join(",")}`)
      for (const m of memberships) {
        if (where.id.in.includes(m.id) && m.workshopId === where.workshopId && m.isActive === where.isActive) Object.assign(m, data)
      }
    },
  },
  user: {
    findMany: async ({ where }: { where: UserWhere }) => users.filter((u) => matchUser(u, where)),
    count: async ({ where }: { where: UserWhere }) => users.filter((u) => matchUser(u, where)).length,
    updateMany: async ({ where, data }: { where: UserWhere; data: Partial<U> }) => {
      ops.push(`write:user.updateMany:${typeof where.id === "string" ? where.id : where.id?.in?.join(",")}:${Object.keys(data).join("+")}`)
      if (typeof where.id === "string") beforeUserWrite?.(where.id, data)
      const hit = users.filter((u) => matchUser(u, where))
      for (const u of hit) Object.assign(u, data)
      return { count: hit.length }
    },
  },
  workshopTeam: {
    findMany: async ({ where }: { where: { id: IdFilter; workshopId: string } }) =>
      teams.filter((t) => matchId(t.id, where.id) && t.workshopId === where.workshopId),
  },
  technician: {
    findMany: async ({ where }: { where: { id: IdFilter; workshopId: string } }) =>
      technicians
        .filter((t) => matchId(t.id, where.id) && t.workshopId === where.workshopId)
        .map((t) => ({ id: t.id, linkedUsers: users.filter((u) => u.technicianId === t.id).map((u) => ({ id: u.id })) })),
  },
  auditLog: {
    findFirst: async ({ where }: { where: { workshopId: string; entityId: string; action: string } }) => {
      const hit = audits
        .filter((a) => a.workshopId === where.workshopId && a.entityId === where.entityId && a.action === where.action)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
      return hit ? { id: hit.id, metadataJson: hit.metadataJson } : null
    },
    create: async ({ data }: { data: { workshopId: string; entityId: string; action: string; metadataJson: string } }) => {
      ops.push(`write:auditLog.create:${data.action}`)
      audits.push({ id: `audit-${audits.length}`, createdAt: new Date(), ...data })
    },
  },
}

mock.module("@/lib/db", () => ({ prisma: db }))

const { reopenBranchTx, getBranchReopenPreview } = await import("./reopen-branch-db")

const now = new Date("2026-11-30T09:00:00Z")
const at = (n: number) => new Date(Date.UTC(2026, 0, n))

function ws(id: string, createdAt: Date, over: Partial<W> = {}): W {
  return {
    id,
    name: `Şube ${id}`,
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

function closedAudit(over: Record<string, unknown> = {}): A {
  return {
    id: "audit-closed",
    workshopId: "acc",
    entityId: "b1",
    action: "branch_closed",
    createdAt: at(20),
    metadataJson: JSON.stringify({
      deactivatedMembershipIds: ["m-owner-b1", "m-staff-b1", "m-foreign-id"],
      deactivatedUserIds: ["u-staff", "u-usta", "u-foreign"],
      repointedUsers: [{ userId: "u-moved", workshopId: "b2", role: "staff" }],
      revokedInviteIds: ["i1"],
      ...over,
    }),
  }
}

beforeEach(() => {
  workshops = [
    ws("acc", at(1), { extraBranchSlots: 2, paidBranchSlots: 2 }),
    ws("b1", at(2), { closedAt: at(20) }),
    ws("b2", at(3)),
    ws("other-b", at(1), { organizationId: "other-org", closedAt: at(5) }),
  ]
  users = [
    { id: "owner", workshopId: "acc", isActive: true },
    { id: "u-staff", workshopId: "b1", isActive: false },
    { id: "u-usta", workshopId: "b1", isActive: false },
    // Kapatmada b2'ye taşındı: ev atölyesi b2 kalır.
    { id: "u-moved", workshopId: "b2", isActive: true },
    // Kayıtta var ama başka şubenin kullanıcısı: dokunulmaz.
    { id: "u-foreign", workshopId: "b2", isActive: false },
  ]
  memberships = [
    { id: "m-owner-acc", userId: "owner", workshopId: "acc", role: "owner", isActive: true },
    { id: "m-owner-b1", userId: "owner", workshopId: "b1", role: "owner", isActive: false },
    { id: "m-staff-b1", userId: "u-staff", workshopId: "b1", role: "staff", isActive: false },
    { id: "m-foreign-id", userId: "u-foreign", workshopId: "b2", role: "staff", isActive: false },
  ]
  audits = [closedAudit()]
  teams = [
    { id: "t1", workshopId: "b1" },
    { id: "t-b2", workshopId: "b2" },
  ]
  technicians = [
    { id: "tech1", workshopId: "b1" },
    { id: "tech2", workshopId: "b1" },
    { id: "tech-b2", workshopId: "b2" },
  ]
  ops = []
  beforeUserWrite = null
})

const reopen = (branchId = "b1", restoreAccess = true) =>
  reopenBranchTx(db as never, { actorUserId: "admin", source: "admin", branchId, restoreAccess, now })
const writes = () => ops.filter((op) => op.startsWith("write:"))
const closedAt = (id: string) => workshops.find((w) => w.id === id)?.closedAt

describe("reopenBranchTx", () => {
  test("önce hesap sonra şube kilitlenir, yazımlar kilitten sonra (#1127)", async () => {
    const res = await reopen()
    expect(res.ok).toBe(true)
    expect(ops.filter((op) => op.startsWith("lock:"))).toEqual(["lock:account:acc", "lock:branches:b1"])
    expect(ops.findIndex((op) => op.startsWith("write:"))).toBeGreaterThan(1)
  })

  test("hak sayımı (workshop.findMany) şube kilidinden SONRA okunur", async () => {
    await reopen()
    const lock = ops.indexOf("lock:branches:b1")
    expect(lock).toBeGreaterThan(-1)
    const reads = ops.map((op, i) => (op === "read:workshop.findMany" ? i : -1)).filter((i) => i >= 0)
    expect(reads.length).toBeGreaterThan(0)
    expect(reads.some((i) => i > lock)).toBe(true)
    expect(Math.max(...reads)).toBeGreaterThan(lock)
  })

  test("başarı: closedAt temizlenir, hak kullanımı bir artar, denetim aynı işlemde yazılır", async () => {
    const res = await reopen()
    expect(res).toEqual({
      ok: true,
      branchName: "Şube b1",
      usedAfter: 2,
      limit: 2,
      accountWorkshopId: "acc",
      ownerCount: 1,
      reactivated: { memberships: 1, users: 2, homes: 0, links: 0 },
    })
    expect(closedAt("b1")).toBeNull()
    const created = audits.filter((a) => a.action === "branch_reopened")
    expect(created).toHaveLength(1)
    expect(created[0].workshopId).toBe("acc")
    expect(JSON.parse(created[0].metadataJson as string)).toMatchObject({
      branchId: "b1",
      usedBefore: 1,
      usedAfter: 2,
      limit: 2,
      restoreAccess: true,
      source: "admin",
      sourceAuditId: "audit-closed",
      // Sahip üyeliği önce ayrıca açıldığı için "geri açılan" listesinde değil.
      reactivatedMembershipIds: ["m-staff-b1"],
      reactivatedUserIds: ["u-staff", "u-usta"],
      ownerMembershipUserIds: ["owner"],
      notRestored: { revokedInvites: true },
    })
  })

  test("CLI: actorUserId null ve source cli denetim kaydına yazılır (#1216)", async () => {
    const res = await reopenBranchTx(db as never, {
      actorUserId: null,
      source: "cli",
      branchId: "b1",
      restoreAccess: true,
      now,
    })
    expect(res.ok).toBe(true)
    const created = audits.find((a) => a.action === "branch_reopened") as A & { actorUserId?: string | null }
    expect(created.actorUserId).toBeNull()
    expect(JSON.parse(created.metadataJson as string).source).toBe("cli")
  })

  test("geri açma yalnız bu şubenin pasif satırlarına dokunur; yabancı kimlik yok sayılır", async () => {
    await reopen()
    const m = (id: string) => memberships.find((x) => x.id === id) as M
    expect(m("m-staff-b1").isActive).toBe(true)
    expect(m("m-foreign-id").isActive).toBe(false)
    const u = (id: string) => users.find((x) => x.id === id) as U
    expect(u("u-staff").isActive).toBe(true)
    // Kullanıcı adıyla giren pasifleşmiş usta da geri açılır.
    expect(u("u-usta").isActive).toBe(true)
    expect(u("u-foreign").isActive).toBe(false)
  })

  test("ev atölyesi başka yere geçmiş taşınan kullanıcıya dokunulmaz, atlama denetime yazılır", async () => {
    users.find((x) => x.id === "u-moved")!.workshopId = "acc"
    await reopen()
    expect(users.find((x) => x.id === "u-moved")?.workshopId).toBe("acc")
    expect(ops.join("|")).not.toContain("u-moved")
    const meta = JSON.parse(audits.find((a) => a.action === "branch_reopened")?.metadataJson as string)
    expect(meta.skippedRestores).toEqual([{ userId: "u-moved", kind: "home", reason: "moved" }])
    expect(meta.restoredHomeUsers).toEqual([])
  })

  test("restoreAccess kapalı: yalnız sahip erişimi açılır", async () => {
    await reopen("b1", false)
    expect(memberships.find((x) => x.id === "m-owner-b1")?.isActive).toBe(true)
    expect(memberships.find((x) => x.id === "m-staff-b1")?.isActive).toBe(false)
    expect(users.find((x) => x.id === "u-staff")?.isActive).toBe(false)
    expect(writes().some((op) => op.startsWith("write:user.updateMany"))).toBe(false)
  })

  test("branch_closed kaydı yoksa yalnız sahip erişimi açılır", async () => {
    audits = []
    const res = await reopen()
    expect(res.ok).toBe(true)
    expect(memberships.find((x) => x.id === "m-owner-b1")?.isActive).toBe(true)
    expect(memberships.find((x) => x.id === "m-staff-b1")?.isActive).toBe(false)
  })

  test("sahip üyeliği hiç yoksa oluşturulur", async () => {
    memberships = memberships.filter((x) => x.id !== "m-owner-b1")
    await reopen()
    expect(memberships.find((x) => x.userId === "owner" && x.workshopId === "b1")).toMatchObject({
      role: "owner",
      isActive: true,
    })
  })

  test("pasif sahip hesabından üyelik açılmaz", async () => {
    users[0].isActive = false
    await reopen("b1", false)
    expect(memberships.find((x) => x.id === "m-owner-b1")?.isActive).toBe(false)
  })

  test("birden fazla kapatma kaydında en yenisi kullanılır", async () => {
    audits.unshift({ ...closedAudit({ deactivatedMembershipIds: ["m-foreign-id"], deactivatedUserIds: [] }), id: "audit-old", createdAt: at(10) })
    await reopen()
    expect(memberships.find((x) => x.id === "m-staff-b1")?.isActive).toBe(true)
  })

  test("hak dolu: açık hata, kilitten başka hiçbir yazım yok", async () => {
    workshops.find((w) => w.id === "acc")!.extraBranchSlots = 1
    const res = await reopen()
    expect(res).toEqual({
      ok: false,
      reason: "no_slot",
      error: "Şube hakkı yetersiz (1/1). Önce hesabın ek şube hakkını artırın.",
    })
    expect(writes()).toEqual([])
    expect(closedAt("b1")).not.toBeNull()
  })

  test("dönem sonunda iptal edilecek hak yeni şube açmaya yetmez", async () => {
    Object.assign(workshops[0], {
      addons: ["multiBranch"],
      addonCancellations: [{ key: "multiBranch", quantity: 1, requestedAt: at(5).toISOString(), effectiveAt: at(25).toISOString() }],
    })
    const res = await reopen()
    expect(res).toMatchObject({ ok: false, reason: "no_slot" })
    expect(!res.ok && res.error).toContain("1 şube hakkı")
    expect(writes()).toEqual([])
  })

  test("deneme hesabında hak 0: reddedilir", async () => {
    Object.assign(workshops[0], { subscriptionStatus: "trialing", extraBranchSlots: 0 })
    const res = await reopen()
    expect(res).toMatchObject({ ok: false, reason: "no_slot" })
    expect(writes()).toEqual([])
  })

  test("zaten açık şube: not_closed, yazım yok", async () => {
    const res = await reopen("b2")
    expect(res).toMatchObject({ ok: false, reason: "not_closed" })
    expect(writes()).toEqual([])
  })

  test("ana şube ve olmayan şube reddedilir", async () => {
    expect(await reopen("acc")).toMatchObject({ ok: false, reason: "is_account" })
    expect(await reopen("yok")).toMatchObject({ ok: false, reason: "not_found" })
    expect(writes()).toEqual([])
  })

  test("kuruluşsuz atölye: not_found", async () => {
    workshops.push(ws("solo", at(1), { organizationId: null, closedAt: at(3) }))
    expect(await reopen("solo")).toMatchObject({ ok: false, reason: "not_found" })
  })

  test("kapat-aç turu: yeniden açılan şube hakta tekrar sayılır", async () => {
    await reopen()
    workshops.find((w) => w.id === "b2")!.closedAt = at(25)
    // b1 açık (1 kullanılan), b2 kapalı: hak 2'ye kadar boş, b2 de açılabilir.
    expect(await reopen("b2")).toMatchObject({ ok: true, usedAfter: 2 })
    // Üçüncü bir şube açılamaz: hak dolu.
    workshops.push(ws("b3", at(4), { closedAt: at(26) }))
    expect(await reopen("b3")).toMatchObject({ ok: false, reason: "no_slot" })
  })
})

describe("kapanışta silinen bağların ve ev atölyesinin geri verilmesi (#1511)", () => {
  const user = (id: string) => users.find((x) => x.id === id) as U
  const meta = () => JSON.parse(audits.find((a) => a.action === "branch_reopened")?.metadataJson as string)

  beforeEach(() => {
    users.push(
      { id: "u-home", workshopId: "b2", isActive: true, role: "staff", username: null, teamId: null, technicianId: null },
      { id: "u-away", workshopId: "b2", isActive: true, role: "owner", username: null, teamId: null, technicianId: null },
    )
    memberships.push({ id: "m-home-b1", userId: "u-home", workshopId: "b1", role: "usta", isActive: false })
    audits = [
      closedAudit({
        deactivatedMembershipIds: ["m-owner-b1", "m-home-b1"],
        repointedUsers: [
          { userId: "u-home", workshopId: "b2", role: "staff", clearedTeamId: "t1", clearedTechnicianId: "tech1" },
        ],
        clearedLinks: [{ userId: "u-away", clearedTeamId: "t1", clearedTechnicianId: "tech2" }],
      }),
    ]
  })

  test("taşınan kullanıcı eve döner: ev atölyesi, üyelik rolü, ekip ve personel bağı", async () => {
    const res = await reopen()
    expect(user("u-home")).toMatchObject({ workshopId: "b1", role: "usta", teamId: "t1", technicianId: "tech1" })
    expect(res.ok && res.reactivated).toMatchObject({ homes: 1, links: 3 })
    expect(meta()).toMatchObject({
      restoredHomeUsers: [{ userId: "u-home", fromWorkshopId: "b2", role: "usta" }],
      restoredLinks: [
        { userId: "u-home", teamId: "t1", technicianId: "tech1" },
        { userId: "u-away", teamId: "t1" },
      ],
      skippedRestores: [{ userId: "u-away", kind: "technician", reason: "home_elsewhere" }],
    })
  })

  test("ev atölyesi başka yerde kalan kullanıcıda yalnız ekip döner", async () => {
    await reopen()
    expect(user("u-away")).toMatchObject({ workshopId: "b2", role: "owner", teamId: "t1", technicianId: null })
  })

  test("kullanıcı bu arada başka ekip aldıysa ona dokunulmaz", async () => {
    user("u-away").teamId = "t-b2"
    await reopen()
    expect(user("u-away").teamId).toBe("t-b2")
    expect(meta().skippedRestores).toContainEqual({ userId: "u-away", kind: "team", reason: "occupied" })
  })

  test("başka atölyenin ekip/personel kimliği (sahte denetim) bağlanmaz", async () => {
    audits = [
      closedAudit({
        deactivatedMembershipIds: ["m-home-b1"],
        repointedUsers: [
          { userId: "u-home", workshopId: "b2", clearedTeamId: "t-b2", clearedTechnicianId: "tech-b2" },
        ],
      }),
    ]
    await reopen()
    expect(user("u-home")).toMatchObject({ workshopId: "b1", teamId: null, technicianId: null })
    expect(meta().skippedRestores).toEqual([
      { userId: "u-home", kind: "team", reason: "not_in_branch" },
      { userId: "u-home", kind: "technician", reason: "not_in_branch" },
    ])
  })

  test("hesap kuruluşu dışındaki kullanıcıya dokunulmaz", async () => {
    user("u-away").workshopId = "other-b"
    await reopen()
    expect(user("u-away")).toMatchObject({ workshopId: "other-b", teamId: null })
    expect(meta().skippedRestores).toContainEqual({ userId: "u-away", kind: "team", reason: "foreign_workshop" })
  })

  test("personel kaydı başka kullanıcıya bağlıysa bağlanmaz", async () => {
    users.push({ id: "u-other", workshopId: "b1", isActive: true, technicianId: "tech1" })
    await reopen()
    expect(user("u-home").technicianId).toBeNull()
    expect(meta().skippedRestores).toContainEqual({ userId: "u-home", kind: "technician", reason: "taken" })
  })

  test("başka yerde personel bağı edinmiş kullanıcının ana şubesi taşınmaz", async () => {
    user("u-home").technicianId = "tech-b2"
    await reopen()
    expect(user("u-home")).toMatchObject({ workshopId: "b2", role: "staff" })
    expect(meta().skippedRestores).toContainEqual({ userId: "u-home", kind: "home", reason: "linked_elsewhere" })
  })

  test("şube üyeliği yoksa ana şube taşınmaz (rol uydurulmaz)", async () => {
    memberships = memberships.filter((m) => m.id !== "m-home-b1")
    await reopen()
    expect(user("u-home").workshopId).toBe("b2")
    expect(meta().skippedRestores).toContainEqual({ userId: "u-home", kind: "home", reason: "no_branch_membership" })
  })

  test("yarış: ana şube yazımı sıfır satır etkilerse kullanıcı değişmez, bağları da atlanır", async () => {
    beforeUserWrite = (id, data) => {
      if (id === "u-home" && data.workshopId === "b1") user("u-home").workshopId = "elsewhere"
    }
    const res = await reopen()
    expect(user("u-home")).toMatchObject({ workshopId: "elsewhere", role: "staff", teamId: null, technicianId: null })
    expect(res.ok && res.reactivated.homes).toBe(0)
    const m = meta()
    expect(m.restoredHomeUsers).toEqual([])
    expect(m.restoredLinks).toEqual([{ userId: "u-away", teamId: "t1" }])
    expect(m.skippedRestores).toEqual(
      expect.arrayContaining([
        { userId: "u-home", kind: "home", reason: "raced" },
        { userId: "u-home", kind: "team", reason: "home_not_restored" },
        { userId: "u-home", kind: "technician", reason: "home_not_restored" },
      ]),
    )
  })

  test("yarış: personel bağı edinen kullanıcının ana şubesi taşınmaz (technicianId koruması)", async () => {
    beforeUserWrite = (id, data) => {
      if (id === "u-home" && data.workshopId === "b1") user("u-home").technicianId = "tech-b2"
    }
    await reopen()
    expect(user("u-home")).toMatchObject({ workshopId: "b2", technicianId: "tech-b2", teamId: null })
    expect(meta().skippedRestores).toContainEqual({ userId: "u-home", kind: "home", reason: "raced" })
    expect(meta().restoredHomeUsers).toEqual([])
  })

  test("yarış: clearedLinks kullanıcısının ekip yazımı sıfır satır etkilerse değişmez", async () => {
    beforeUserWrite = (id, data) => {
      if (id === "u-away" && data.teamId === "t1") user("u-away").teamId = "t-b2"
    }
    await reopen()
    expect(user("u-away").teamId).toBe("t-b2")
    expect(meta().skippedRestores).toContainEqual({ userId: "u-away", kind: "team", reason: "raced" })
    expect(meta().restoredLinks).toEqual([{ userId: "u-home", teamId: "t1", technicianId: "tech1" }])
  })

  test("restoreAccess kapalı: ev atölyesi ve bağlara yazılmaz", async () => {
    await reopen("b1", false)
    expect(user("u-home")).toMatchObject({ workshopId: "b2", teamId: null })
    expect(writes().some((op) => op.startsWith("write:user.updateMany"))).toBe(false)
  })

  test("yazımlar iki kilitten sonra gelir", async () => {
    await reopen()
    const lastLock = ops.lastIndexOf("lock:branches:b1")
    expect(ops.findIndex((op) => op.startsWith("write:user.updateMany:u-home"))).toBeGreaterThan(lastLock)
  })

  test("önizleme taşınan kullanıcı ve bağ sayısını gösterir, yazmaz", async () => {
    const preview = await getBranchReopenPreview("b1")
    expect(preview?.restorable).toEqual({ memberships: 2, users: 2, homes: 1, links: 3 })
    expect(writes()).toEqual([])
  })
})

describe("getBranchReopenPreview", () => {
  test("hak durumu ve geri açılabilecek kayıt sayıları", async () => {
    const preview = await getBranchReopenPreview("b1")
    expect(preview).toEqual({
      slots: { used: 1, limit: 2, pendingCancel: 0, canCreate: true },
      // m-foreign-id başka şubenin satırı, u-foreign başka şubenin kullanıcısı: sayılmaz.
      restorable: { memberships: 2, users: 2, homes: 0, links: 0 },
      activeOwners: 1,
    })
    expect(writes()).toEqual([])
  })

  test("hesabın aktif sahibi yoksa activeOwners 0 (#1216)", async () => {
    users[0].isActive = false
    expect((await getBranchReopenPreview("b1"))?.activeOwners).toBe(0)
  })

  test("açık şube için null", async () => {
    expect(await getBranchReopenPreview("b2")).toBeNull()
  })
})
