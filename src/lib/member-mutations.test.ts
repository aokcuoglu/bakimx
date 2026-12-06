import { describe, expect, test } from "bun:test"
import {
  actorWithLockedRole,
  guardMemberActiveChangeAsActorTx,
  guardMemberActiveChangeTx,
  guardMemberEditAsActorTx,
  guardMemberRoleChangeAsActorTx,
  guardMemberRoleChangeTx,
  assertTechnicianLinkableTx,
  TechnicianLinkError,
  syncTechnicianActiveTx,
  syncTechnicianRoleTx,
  writeMemberTx,
} from "./member-mutations"
import { SeatLimitError } from "./rbac"
import { MEMBER_EDIT_FORBIDDEN } from "./roles"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { LastActiveOwnerError, MemberTargetMissingError } from "./member-mutations"

const OWNER = { role: "owner", isActive: true, technicianId: null }

type Calls = { locked: string[]; techUpdates: unknown[]; order: string[] }

function fakeTx(
  opts: { memberOf?: string; activeOwners?: number; activeUsers?: number; seatLimit?: number; target?: { role: string; isActive: boolean; technicianId: string | null } } = {}
) {
  const calls: Calls = { locked: [], techUpdates: [], order: [] }
  const tx = {
    $queryRaw: async (_s: TemplateStringsArray, ...v: unknown[]) => {
      calls.locked.push(String(v[0]))
      calls.order.push("lock")
      return []
    },
    user: {
      findFirst: async (args: { where: { id: string; workshopId: string } }) => {
        calls.order.push("read")
        return args.where.workshopId !== (opts.memberOf ?? "w1")
          ? null
          : args.where.id === "u2" ? { role: "usta", isActive: true, technicianId: null } : (opts.target ?? { role: "usta", isActive: true, technicianId: "t1" })
      },
      count: async (args: { where: { role?: string } }) => {
        calls.order.push("count")
        return args.where.role === "owner" ? (opts.activeOwners ?? 2) : (opts.activeUsers ?? 1)
      },
    },
    invite: { count: async () => 0 },
    workshop: {
      // starter: koltuk limiti 1 (ek koltuk yok); extraSeats ile genişletilir.
      findUnique: async () => ({
        planTier: "starter",
        extraSeats: (opts.seatLimit ?? 1) - 1,
        subscriptionStatus: "active",
        approvalStatus: "approved",
        trialEndsAt: null,
        liteFreeGrantedAt: null,
        currentPeriodEnd: new Date(Date.now() + 86_400_000),
      }),
    },
    technician: {
      updateMany: async (args: unknown) => {
        calls.techUpdates.push(args)
        return {}
      },
      findFirst: async () => null,
    },
  }
  return { tx, calls }
}

describe("guardMemberRoleChangeTx (#1491)", () => {
  test("atölye satırını kilitler", async () => {
    const { tx, calls } = fakeTx()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, { workshopId: "w1", userId: "u1", newRole: "usta" })
    expect(calls.locked).toEqual(["w1"])
  })

  test("son aktif sahibi düşürmeyi reddeder", async () => {
    const { tx } = fakeTx({ activeOwners: 1, target: OWNER })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberRoleChangeTx(tx as any, { workshopId: "w1", userId: "u1", newRole: "manager" })
    ).rejects.toBeInstanceOf(LastActiveOwnerError)
  })

  test("birden çok sahip varken düşürmeye izin verir", async () => {
    const { tx } = fakeTx({ activeOwners: 2, target: OWNER })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, { workshopId: "w1", userId: "u1", newRole: "manager" })
  })

  test("zaten pasif sahip için sayım atlanır", async () => {
    const { tx } = fakeTx({ activeOwners: 1, target: { ...OWNER, isActive: false } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, {
      workshopId: "w1",
      userId: "u1",
      newRole: "manager",
    })
  })
})

describe("kilit sırası (#1491)", () => {
  test("rol kapısı: atölye kilidi okuma ve sayımdan ÖNCE", async () => {
    const { tx, calls } = fakeTx({ activeOwners: 2, target: OWNER })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, { workshopId: "w1", userId: "u1", newRole: "manager" })
    expect(calls.order).toEqual(["lock", "read", "count"])
  })

  test("aktiflik kapısı: atölye kilidi okuma ve sayımdan ÖNCE", async () => {
    const { tx, calls } = fakeTx({ activeOwners: 2, target: OWNER })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: false })
    expect(calls.order[0]).toBe("lock")
    expect(calls.order[1]).toBe("read")
    expect(calls.order.indexOf("lock")).toBe(calls.order.lastIndexOf("lock"))
  })
})

type ActorRow = {
  role: string
  workshopId: string
  isActive: boolean
  team?: { workshopId: string; permissions: string[] } | null
}

/** Aktör okumasını (`where.workshopId` yok), hedef okumasını ve sahip sayımını ayrı izleyen sahte işlem. */
function actorTx(opts: {
  actor?: ActorRow | null
  membership?: { role: string; isActive: boolean } | null
  target?: { role: string; isActive?: boolean }
  activeOwners?: number
}) {
  const order: string[] = []
  const tx = {
    $queryRaw: async () => {
      order.push("lock")
      return []
    },
    user: {
      findFirst: async (args: { where: { id: string; workshopId?: string; isActive?: true } }) => {
        if (args.where.workshopId === undefined) {
          order.push("actor")
          const a = opts.actor === undefined ? { role: "manager", workshopId: "w1", isActive: true } : opts.actor
          return a && a.isActive ? { role: a.role, workshopId: a.workshopId, team: a.team ?? null } : null
        }
        order.push("target")
        if (args.where.workshopId !== "w1") return null
        return {
          role: opts.target?.role ?? "usta",
          isActive: opts.target?.isActive ?? true,
          technicianId: null,
          teamId: null,
          email: "hedef@example.com",
          username: null,
        }
      },
      count: async () => {
        order.push("count")
        return opts.activeOwners ?? 2
      },
    },
    workshopMembership: {
      findFirst: async (args: { where: { workshopId: string } }) => {
        order.push("membership")
        const m = opts.membership
        return m && m.isActive && args.where.workshopId === "w1" ? { role: m.role } : null
      },
    },
  }
  return { tx, order }
}

describe("rütbe kapısı kilit altında (#1498, #1510)", () => {
  const FORBIDDEN = "Bu kullanıcıyı düzenleme yetkiniz yok."
  const ROLE_ARGS = { workshopId: "w1", userId: "u1", newRole: "usta" as const, actorId: "a1" }
  const ACTIVE_ARGS = { workshopId: "w1", userId: "u1", isActive: false, actorId: "a1" }

  test("rol kapısı: eşit rütbeli taze satırı reddeder; sıra kilit → aktör → hedef", async () => {
    const { tx, order } = actorTx({ target: { role: "manager" } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberRoleChangeAsActorTx(tx as any, ROLE_ARGS)).rejects.toThrow(FORBIDDEN)
    expect(order).toEqual(["lock", "actor", "target"])
  })

  test("aktiflik kapısı: eşit rütbeli taze satırı reddeder, sahip sayımından önce", async () => {
    const { tx, order } = actorTx({ target: { role: "manager", isActive: false } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberActiveChangeAsActorTx(tx as any, { ...ACTIVE_ARGS, isActive: true })).rejects.toThrow(FORBIDDEN)
    expect(order).toEqual(["lock", "actor", "target"])
  })

  test("oturumdan sonra rütbesi düşürülen aktör rol ve aktiflik kapısında reddedilir", async () => {
    const demoted = { actor: { role: "usta", workshopId: "w1", isActive: true }, target: { role: "manager" } }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberRoleChangeAsActorTx(actorTx(demoted).tx as any, ROLE_ARGS)).rejects.toThrow(FORBIDDEN)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberActiveChangeAsActorTx(actorTx(demoted).tx as any, ACTIVE_ARGS)).rejects.toThrow(FORBIDDEN)
  })

  test("taze aktör rolünü aşan rol atanamaz", async () => {
    const { tx } = actorTx({ actor: { role: "manager", workshopId: "w1", isActive: true } })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberRoleChangeAsActorTx(tx as any, { ...ROLE_ARGS, newRole: "owner" })
    ).rejects.toThrow("Kendinizden yüksek bir rol atayamazsınız.")
  })

  test("sahip sahibe dokunur; son aktif sahip koruması yine çalışır", async () => {
    const owner = { role: "owner", workshopId: "w1", isActive: true }
    const ok = actorTx({ actor: owner, target: { role: "owner" }, activeOwners: 2 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeAsActorTx(ok.tx as any, { ...ROLE_ARGS, newRole: "manager" })
    const last = actorTx({ actor: owner, target: { role: "owner" }, activeOwners: 1 })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberRoleChangeAsActorTx(last.tx as any, { ...ROLE_ARGS, newRole: "manager" })
    ).rejects.toBeInstanceOf(LastActiveOwnerError)
    const lastActive = actorTx({ actor: owner, target: { role: "owner" }, activeOwners: 1 })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeAsActorTx(lastActive.tx as any, ACTIVE_ARGS)
    ).rejects.toBeInstanceOf(LastActiveOwnerError)
  })

  test("pasif aktör ya da üyeliksiz aktör: MEMBER_EDIT_FORBIDDEN, hedef okunmaz", async () => {
    for (const c of [
      actorTx({ actor: null }),
      actorTx({ actor: { role: "owner", workshopId: "w-ev", isActive: true }, membership: null }),
    ]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      await expect(guardMemberRoleChangeAsActorTx(c.tx as any, ROLE_ARGS)).rejects.toThrow(MEMBER_EDIT_FORBIDDEN)
      expect(c.order).not.toContain("target")
    }
  })

  test("konsol: aktör yok, eşit rütbeli hedef değiştirilebilir", async () => {
    const { tx } = fakeTx({ target: { role: "manager", isActive: true, technicianId: null } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, { workshopId: "w1", userId: "u1", newRole: "usta" })
  })

  test("konsol: yönetici hedefi pasifleştirmek geçer", async () => {
    const { tx } = fakeTx({ target: { role: "manager", isActive: true, technicianId: null } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: false })
  })
})

describe("ekip izinleri kilit altında okunur (#1510)", () => {
  const ARGS = { workshopId: "w1", userId: "u1", actorId: "a1" }
  const NOT_ALLOWED = "Bu işlem için yetkiniz yok."
  const narrowed = (permissions: string[]) => ({
    role: "manager",
    workshopId: "w1",
    isActive: true,
    team: { workshopId: "w1", permissions },
  })

  test("oturumdan sonra ekip izinleri daraltılan müdür kilit altında reddedilir", async () => {
    const { tx } = actorTx({ actor: narrowed(["records.create"]) })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberEditAsActorTx(tx as any, ARGS)).rejects.toThrow(NOT_ALLOWED)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberRoleChangeAsActorTx(actorTx({ actor: narrowed([]) }).tx as any, { ...ARGS, newRole: "usta" })).rejects.toThrow(NOT_ALLOWED)
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeAsActorTx(actorTx({ actor: narrowed([]) }).tx as any, { ...ARGS, isActive: false })
    ).rejects.toThrow(NOT_ALLOWED)
  })

  test("team.manage taşıyan ekip geçer; ekipsiz müdür statik matrisle geçer", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    const withTeam = await guardMemberEditAsActorTx(actorTx({ actor: narrowed(["team.manage"]) }).tx as any, ARGS)
    expect(withTeam.actor.teamPermissions).toEqual(["team.manage"])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    const noTeam = await guardMemberEditAsActorTx(actorTx({}).tx as any, ARGS)
    expect(noTeam.actor.teamPermissions).toBeNull()
  })

  test("sahip ekip izninden etkilenmez", async () => {
    const owner = { role: "owner", workshopId: "w1", isActive: true, team: { workshopId: "w1", permissions: [] } }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    const { actor } = await guardMemberEditAsActorTx(actorTx({ actor: owner }).tx as any, ARGS)
    expect(actor.role).toBe("owner")
  })

  test("actorWithLockedRole: başka atölyenin ekibi yalnız kısıtlar", () => {
    const foreign = { workshopId: "w-ev", permissions: ["team.manage", "billing.manage"] }
    expect(actorWithLockedRole("manager", foreign, "w1").teamPermissions).toEqual(["team.manage"])
    expect(actorWithLockedRole("owner", foreign, "w1").teamPermissions).toBeNull()
    expect(actorWithLockedRole("usta", null, "w1")).toEqual({ role: "usta", teamPermissions: null })
  })
})

describe("writeMemberTx (#1491)", () => {
  test("yazım atölye süzgeciyle yapılır; eşleşme 0 ise MemberTargetMissingError", async () => {
    const seen: unknown[] = []
    const tx = (count: number) => ({
      user: {
        updateMany: async (a: unknown) => {
          seen.push(a)
          return { count }
        },
      },
    })
    await writeMemberTx(tx(1), { workshopId: "w1", userId: "u1", data: { isActive: false } })
    expect(seen).toEqual([{ where: { id: "u1", workshopId: "w1" }, data: { isActive: false } }])
    await expect(writeMemberTx(tx(0), { workshopId: "w1", userId: "u1", data: { isActive: false } })).rejects.toBeInstanceOf(MemberTargetMissingError)
  })
})

describe("hedef bu atölyede değilse (#1491)", () => {
  test("rol kapısı MemberTargetMissingError fırlatır", async () => {
    const { tx } = fakeTx({ memberOf: "w2" })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberRoleChangeTx(tx as any, { workshopId: "w1", userId: "u1", newRole: "manager" })
    ).rejects.toBeInstanceOf(MemberTargetMissingError)
  })

  test("aktiflik kapısı MemberTargetMissingError fırlatır", async () => {
    const { tx } = fakeTx({ memberOf: "w2" })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: false })
    ).rejects.toBeInstanceOf(MemberTargetMissingError)
  })

  test("atölye tarafı mesajı korunur; konsol hatayı yeniden fırlatmadan eşler", () => {
    expect(new MemberTargetMissingError().message).toBe("Kullanıcı bulunamadı.")
    expect(new MemberTargetMissingError()).toBeInstanceOf(Error)
    const src = readFileSync(join(process.cwd(), "src/app/admin/actions.ts"), "utf8")
    const start = src.indexOf("function memberMutationFailure(")
    const body = src.slice(start, src.indexOf("\n}\n", start))
    expect(body).toContain("e instanceof MemberTargetMissingError")
    expect(body).toContain("Kullanıcı bu iş yerinde bulunamadı.")
  })
})

describe("guardMemberActiveChangeTx (#1491)", () => {
  test("koltuklar doluyken yeniden aktifleştirmeyi reddeder", async () => {
    const { tx } = fakeTx({ activeUsers: 1, seatLimit: 1, target: { role: "usta", isActive: false, technicianId: null } })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: true })
    ).rejects.toBeInstanceOf(SeatLimitError)
  })

  test("zaten aktif üyeyi yeniden aktifleştirmek koltuk istemez", async () => {
    const { tx } = fakeTx({ activeUsers: 1, seatLimit: 1 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: true })
  })

  test("koltuk varken yeniden aktifleştirmeye izin verir", async () => {
    const { tx } = fakeTx({ activeUsers: 1, seatLimit: 3 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: true })
  })

  test("zaten pasif sahibi pasifleştirmek son-aktif-sahip hatası vermez", async () => {
    const { tx } = fakeTx({ activeOwners: 1, target: { ...OWNER, isActive: false } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: false })
  })

  test("son aktif sahibi pasifleştirmeyi reddeder; pasifleştirme koltuk istemez", async () => {
    const { tx } = fakeTx({ activeOwners: 1, activeUsers: 5, seatLimit: 1, target: OWNER })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u1", isActive: false })
    ).rejects.toBeInstanceOf(LastActiveOwnerError)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", userId: "u2", isActive: false })
  })
})

describe("Technician eşitlemesi (#1491)", () => {
  test("pasifleştirme bağlı Technician'ı atölye filtresiyle pasifleştirir", async () => {
    const { tx, calls } = fakeTx()
    await syncTechnicianActiveTx(tx, { workshopId: "w1", technicianId: "t1", userId: "u1", isActive: false })
    expect(calls.techUpdates).toEqual([{ where: { id: "t1", workshopId: "w1", linkedUsers: { none: { id: { not: "u1" }, isActive: true } } }, data: { isActive: false } }])
  })

  test("rol değişimi Technician.role alanını eşitler", async () => {
    const { tx, calls } = fakeTx()
    await syncTechnicianRoleTx(tx, { workshopId: "w1", technicianId: "t1", userId: "u1", role: "manager" })
    expect(calls.techUpdates).toEqual([
      { where: { id: "t1", workshopId: "w1", linkedUsers: { none: { id: { not: "u1" } } } }, data: { role: "servis_danismani" } },
    ])
  })

  test("bağlı Technician yoksa dokunmaz", async () => {
    const { tx, calls } = fakeTx()
    await syncTechnicianActiveTx(tx, { workshopId: "w1", technicianId: null, userId: "u1", isActive: false })
    await syncTechnicianRoleTx(tx, { workshopId: "w1", technicianId: null, userId: "u1", role: "usta" })
    expect(calls.techUpdates).toEqual([])
  })

  test("başka atölyenin Technician satırı yazılmaz (workshopId süzgeci)", async () => {
    // Gerçek süzgeç DB'de; burada sözleşme: yazım HER ZAMAN çağıranın workshopId'siyle sınırlı.
    const rows = [{ id: "t1", workshopId: "wA", isActive: true }]
    const tx = {
      technician: {
        updateMany: async (a: { where: { id: string; workshopId: string }; data: { isActive?: boolean } }) => {
          for (const r of rows) {
            if (r.id === a.where.id && r.workshopId === a.where.workshopId) Object.assign(r, a.data)
          }
        },
      },
    }
    await syncTechnicianActiveTx(tx, { workshopId: "wB", technicianId: "t1", userId: "u1", isActive: false })
    expect(rows[0].isActive).toBe(true)
  })

  // `linkedUsers.none` süzgecini onurlandıran sahte: gerçek davranış (#1500).
  type ActiveWhere = { id: string; workshopId: string; linkedUsers?: { none: { id: { not: string }; isActive?: true } } }
  const sharedRowTx = (linked: { id: string; isActive: boolean }[], techActive: boolean) => {
    const row = { id: "t1", workshopId: "w1", isActive: techActive }
    const tx = {
      technician: {
        findFirst: async () => null,
        updateMany: async (a: { where: ActiveWhere; data: { isActive?: boolean } }) => {
          const none = a.where.linkedUsers?.none
          const blocked = none ? linked.some((u) => u.id !== none.id.not && (none.isActive === undefined || u.isActive === none.isActive)) : false
          if (row.id === a.where.id && row.workshopId === a.where.workshopId && !blocked) Object.assign(row, a.data)
        },
      },
    }
    return { tx, row }
  }

  test("pasifleştirme: başka AKTİF kullanıcı satırı paylaşıyorsa Technician yazılmaz", async () => {
    const { tx, row } = sharedRowTx([{ id: "u1", isActive: false }, { id: "u2", isActive: true }], true)
    await syncTechnicianActiveTx(tx, { workshopId: "w1", technicianId: "t1", userId: "u1", isActive: false })
    expect(row.isActive).toBe(true)
  })

  test("pasifleştirme: yalnız pasif başka kullanıcı varsa ya da paylaşım yoksa Technician pasifleşir", async () => {
    const a = sharedRowTx([{ id: "u1", isActive: false }, { id: "u2", isActive: false }], true)
    await syncTechnicianActiveTx(a.tx, { workshopId: "w1", technicianId: "t1", userId: "u1", isActive: false })
    expect(a.row.isActive).toBe(false)
    const b = sharedRowTx([{ id: "u1", isActive: false }], true)
    await syncTechnicianActiveTx(b.tx, { workshopId: "w1", technicianId: "t1", userId: "u1", isActive: false })
    expect(b.row.isActive).toBe(false)
  })

  test("yeniden etkinleştirme: başka kullanıcı bağlı olsa da Technician etkinleşir", async () => {
    const { tx, row } = sharedRowTx([{ id: "u1", isActive: true }, { id: "u2", isActive: true }], false)
    await syncTechnicianActiveTx(tx, { workshopId: "w1", technicianId: "t1", userId: "u1", isActive: true })
    expect(row.isActive).toBe(true)
  })
})

/**
 * Çağrı yeri kapısı (#1491): dört action da kapıyı `writeMemberTx`ten ÖNCE
 * çağırmalı ve Technician eşitlemesini içermeli. Kör nokta: kaynak taraması.
 */
describe("çağrı yeri bağlantıları (#1491)", () => {
  const SITES = [
    { file: "src/app/(app)/settings/team/actions.ts", fn: "updateMemberRoleAction", guard: "guardMemberRoleChangeAsActorTx(tx,", sync: "syncTechnicianRoleTx(tx," },
    { file: "src/app/(app)/settings/team/actions.ts", fn: "setMemberActiveAction", guard: "guardMemberActiveChangeAsActorTx(tx,", sync: "syncTechnicianActiveTx(tx," },
    { file: "src/app/admin/actions.ts", fn: "updateWorkshopUserRole", guard: "guardMemberRoleChangeTx(tx,", sync: "syncTechnicianRoleTx(tx," },
    { file: "src/app/admin/actions.ts", fn: "setWorkshopUserActive", guard: "guardMemberActiveChangeTx(tx,", sync: "syncTechnicianActiveTx(tx," },
  ]
  for (const { file, fn, guard, sync } of SITES) {
    test(`${fn} kapıyı kullanıcı yazımından önce çağırır ve Technician'ı eşitler`, () => {
      const src = readFileSync(join(process.cwd(), file), "utf8")
      const start = src.indexOf(`export async function ${fn}(`)
      expect(start).toBeGreaterThan(-1)
      const next = src.indexOf("\nexport ", start + 1)
      const body = src.slice(start, next === -1 ? undefined : next)
      const g = body.indexOf(guard)
      const u = body.indexOf("writeMemberTx(tx,")
      expect(g).toBeGreaterThan(-1)
      expect(u).toBeGreaterThan(-1)
      expect(g).toBeLessThan(u)
      expect(body).toContain(sync)
    })
  }
})

describe("atölye tarafı aktör rolünü kapıya geçirir, konsol geçirmez (#1498)", () => {
  const read = (file: string, fn: string) => {
    const src = readFileSync(join(process.cwd(), file), "utf8")
    const start = src.indexOf(`export async function ${fn}(`)
    return src.slice(start, src.indexOf("\nexport ", start + 1))
  }
  test("atölye action'ları aktör kimliğini verir, oturum rolünü vermez (#1510)", () => {
    for (const fn of ["updateMemberRoleAction", "setMemberActiveAction"]) {
      const body = read("src/app/(app)/settings/team/actions.ts", fn)
      expect(body).toContain("actorId: user.id")
      expect(body).not.toContain("actorRole: user.role")
    }
  })
  test("konsol action'ları aktör vermez", () => {
    for (const fn of ["updateWorkshopUserRole", "setWorkshopUserActive"]) {
      const body = read("src/app/admin/actions.ts", fn)
      expect(body).not.toContain("actorRole")
      expect(body).not.toContain("actorId")
      expect(body).not.toContain("AsActorTx(")
      expect(body).not.toContain("readActorTx(")
    }
  })
})

describe("konsol rol değişimi bağlantısı (#1491)", () => {
  test("kapı ekip çözümlemesinden önce; denetim 'before' taze satırdan", () => {
    const src = readFileSync(join(process.cwd(), "src/app/admin/actions.ts"), "utf8")
    const start = src.indexOf("export async function updateWorkshopUserRole(")
    const body = src.slice(start, src.indexOf("\nexport ", start + 1))
    expect(body.indexOf("guardMemberRoleChangeTx(")).toBeGreaterThan(-1)
    expect(body.indexOf("guardMemberRoleChangeTx(")).toBeLessThan(body.indexOf("defaultTeamIdForRole("))
    expect(body).toContain("previousRole = fresh.role")
    expect(body).toContain("before: previousRole")
  })
})

describe("assertTechnicianLinkableTx (#1500)", () => {
  type FindArgs = { where: { id: string; workshopId: string }; select: { linkedUsers: { where: { id: { not: string } } } } }
  const txWith = (row: { id: string; linkedUsers: { id: string }[] } | null) => {
    const finds: FindArgs[] = []
    const tx = {
      technician: {
        updateMany: async () => ({}),
        findFirst: async (a: FindArgs) => {
          finds.push(a)
          return row
        },
      },
    }
    return { tx, finds }
  }
  const args = { workshopId: "w1", technicianId: "t1", userId: "u1" }

  test("satır yok ya da başka atölyede: missing", async () => {
    const { tx } = txWith(null)
    const err = await assertTechnicianLinkableTx(tx, args).catch((e) => e)
    expect(err).toBeInstanceOf(TechnicianLinkError)
    expect(err.kind).toBe("missing")
    expect(err.message).toBe("Bu teknisyen bulunamadı.")
  })

  test("başka kullanıcıya bağlı: taken", async () => {
    const { tx } = txWith({ id: "t1", linkedUsers: [{ id: "u2" }] })
    const err = await assertTechnicianLinkableTx(tx, args).catch((e) => e)
    expect(err).toBeInstanceOf(TechnicianLinkError)
    expect(err.kind).toBe("taken")
    expect(err.message).toBe("Bu personel kaydı başka bir kullanıcıya bağlı.")
  })

  test("bağsız ya da yalnız aynı kullanıcıya bağlı satır geçer; sorgu atölye ve kendini dışlar", async () => {
    const { tx, finds } = txWith({ id: "t1", linkedUsers: [] })
    await assertTechnicianLinkableTx(tx, args)
    expect(finds[0].where).toEqual({ id: "t1", workshopId: "w1" })
    expect(finds[0].select.linkedUsers.where).toEqual({ id: { not: "u1" } })
  })
})

describe("çağrı yeri kapısı (#1500)", () => {
  const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8")
  const fnBody = (src: string, fn: string) => {
    const start = src.indexOf(`export async function ${fn}(`)
    expect(start).toBeGreaterThan(-1)
    const next = src.indexOf("\nexport ", start + 1)
    return src.slice(start, next === -1 ? undefined : next)
  }

  test("setMemberTechnicianAction bağ kontrolünü kilit altında, yazımdan önce yapar; tx dışı okuma yok", () => {
    const body = fnBody(read("src/app/(app)/settings/team/actions.ts"), "setMemberTechnicianAction")
    const g = body.indexOf("guardMemberEditAsActorTx(tx,")
    const a = body.indexOf("assertTechnicianLinkableTx(tx,")
    const w = body.indexOf("writeMemberTx(tx,")
    expect(g).toBeGreaterThan(-1)
    expect(g).toBeLessThan(a)
    expect(a).toBeLessThan(w)
    expect(body).not.toContain("prisma.technician.findUnique")
  })

  test("createLocalMemberAction satırı kilitten sonra bağsız arar", () => {
    const body = fnBody(read("src/app/(app)/settings/team/actions.ts"), "createLocalMemberAction")
    expect(body.indexOf("FOR UPDATE")).toBeGreaterThan(-1)
    expect(body.indexOf("FOR UPDATE")).toBeLessThan(body.indexOf("linkedUsers: { none: {} }"))
  })
})

describe("guardMemberEditAsActorTx — aktör rolü kilit altında (#1507)", () => {
  const FORBIDDEN = "Bu kullanıcıyı düzenleme yetkiniz yok."
  const ARGS = { workshopId: "w1", userId: "u1", actorId: "a1" }

  test("sıra: kilit → aktör → hedef; aktörün güncel rolünü döner", async () => {
    const { tx, order } = actorTx({})
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    const fresh = await guardMemberEditAsActorTx(tx as any, ARGS)
    expect(order).toEqual(["lock", "actor", "target"])
    expect(fresh.actor.role).toBe("manager")
    expect(fresh.target.role).toBe("usta")
  })

  test("rütbesi düşürülen aktör yönetici hedefi düzenleyemez", async () => {
    const { tx } = actorTx({ actor: { role: "usta", workshopId: "w1", isActive: true }, target: { role: "manager" } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberEditAsActorTx(tx as any, ARGS)).rejects.toThrow(FORBIDDEN)
  })

  test("eşit rütbeli hedef reddedilir; sahip eşitini geçer", async () => {
    const eq = actorTx({ target: { role: "manager" } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberEditAsActorTx(eq.tx as any, ARGS)).rejects.toThrow(FORBIDDEN)
    const owner = actorTx({ actor: { role: "owner", workshopId: "w1", isActive: true }, target: { role: "owner" } })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    const fresh = await guardMemberEditAsActorTx(owner.tx as any, ARGS)
    expect(fresh.actor.role).toBe("owner")
  })

  test("ayna başka atölyedeyse üyelik rolü kullanılır", async () => {
    const { tx, order } = actorTx({
      actor: { role: "owner", workshopId: "w-ev", isActive: true },
      membership: { role: "usta", isActive: true },
      target: { role: "manager" },
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await expect(guardMemberEditAsActorTx(tx as any, ARGS)).rejects.toThrow(FORBIDDEN)
    expect(order).toEqual(["lock", "actor", "membership", "target"])
    const ok = actorTx({
      actor: { role: "usta", workshopId: "w-ev", isActive: true },
      membership: { role: "manager", isActive: true },
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    expect((await guardMemberEditAsActorTx(ok.tx as any, ARGS)).actor.role).toBe("manager")
  })

  test("üyelik yok, üyelik pasif ya da aktör pasif → MEMBER_EDIT_FORBIDDEN, hedef okunmaz", async () => {
    const cases = [
      actorTx({ actor: { role: "owner", workshopId: "w-ev", isActive: true }, membership: null }),
      actorTx({ actor: { role: "owner", workshopId: "w-ev", isActive: true }, membership: { role: "manager", isActive: false } }),
      actorTx({ actor: { role: "owner", workshopId: "w1", isActive: false } }),
    ]
    for (const { tx, order } of cases) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      await expect(guardMemberEditAsActorTx(tx as any, ARGS)).rejects.toThrow(MEMBER_EDIT_FORBIDDEN)
      expect(order).not.toContain("target")
    }
  })
})

describe("üye e-posta action'ları kilitli aktör kapısından geçer (#1507)", () => {
  const src = readFileSync(join(process.cwd(), "src/app/(app)/settings/team/actions.ts"), "utf8")
  const body = (fn: string, kw = "export async function") => {
    const start = src.indexOf(`${kw} ${fn}(`)
    expect(start).toBeGreaterThan(-1)
    const next = src.indexOf("\nexport ", start + 1)
    return src.slice(start, next === -1 ? undefined : next)
  }

  test("memberEmailScope kapıyı run'dan önce çağırır", () => {
    const scope = body("memberEmailScope", "function")
    const g = scope.indexOf("guardMemberEditAsActorTx(tx,")
    expect(g).toBeGreaterThan(-1)
    expect(g).toBeLessThan(scope.indexOf("return run(tx)"))
  })

  test("ekleme/değiştirme, yeniden gönderme ve iptal kapsamı verir", () => {
    expect(body("requestMemberEmail", "async function")).toContain("{ scope }")
    expect(body("resendMemberEmailVerificationAction")).toContain("scope: memberEmailScope(user, userId)")
    expect(body("cancelMemberEmailVerificationAction")).toContain("scope: memberEmailScope(user, userId)")
  })

  test("kaldırma kilitli kapıyla aynı işlemde yazar, bildirim işlemden sonra", () => {
    const remove = body("removeMemberEmailAction")
    expect(src).not.toContain("removeMemberEmail(prisma")
    const g = remove.indexOf("guardMemberEditAsActorTx(tx,")
    const w = remove.indexOf("removeMemberEmailTx(tx,")
    const n = remove.indexOf("sendMemberEmailChangeNotice(")
    expect(g).toBeGreaterThan(-1)
    expect(g).toBeLessThan(w)
    expect(w).toBeLessThan(n)
  })
})
