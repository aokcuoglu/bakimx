import { describe, expect, test } from "bun:test"
import {
  guardMemberActiveChangeTx,
  guardMemberRoleChangeTx,
  syncTechnicianActiveTx,
  syncTechnicianRoleTx,
} from "./member-mutations"
import { SeatLimitError } from "./rbac"

type Calls = { locked: string[]; techUpdates: unknown[] }

function fakeTx(opts: { activeOwners?: number; activeUsers?: number; seatLimit?: number } = {}) {
  const calls: Calls = { locked: [], techUpdates: [] }
  const tx = {
    $queryRaw: async (_s: TemplateStringsArray, ...v: unknown[]) => {
      calls.locked.push(String(v[0]))
      return []
    },
    user: {
      count: async (args: { where: { role?: string } }) =>
        args.where.role === "owner" ? (opts.activeOwners ?? 2) : (opts.activeUsers ?? 1),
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
      update: async (args: unknown) => {
        calls.techUpdates.push(args)
        return {}
      },
    },
  }
  return { tx, calls }
}

describe("guardMemberRoleChangeTx (#1491)", () => {
  test("atölye satırını kilitler", async () => {
    const { tx, calls } = fakeTx()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, { workshopId: "w1", currentRole: "manager", newRole: "usta" })
    expect(calls.locked).toEqual(["w1"])
  })

  test("son aktif sahibi düşürmeyi reddeder", async () => {
    const { tx } = fakeTx({ activeOwners: 1 })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberRoleChangeTx(tx as any, { workshopId: "w1", currentRole: "owner", newRole: "manager" })
    ).rejects.toThrow("Son sahibi")
  })

  test("birden çok sahip varken düşürmeye izin verir", async () => {
    const { tx } = fakeTx({ activeOwners: 2 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, { workshopId: "w1", currentRole: "owner", newRole: "manager" })
  })

  test("zaten pasif sahip için sayım atlanır", async () => {
    const { tx } = fakeTx({ activeOwners: 1 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberRoleChangeTx(tx as any, {
      workshopId: "w1",
      currentRole: "owner",
      newRole: "manager",
      targetIsActive: false,
    })
  })
})

describe("guardMemberActiveChangeTx (#1491)", () => {
  test("koltuklar doluyken yeniden aktifleştirmeyi reddeder", async () => {
    const { tx } = fakeTx({ activeUsers: 1, seatLimit: 1 })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeTx(tx as any, { workshopId: "w1", role: "usta", isActive: true })
    ).rejects.toBeInstanceOf(SeatLimitError)
  })

  test("koltuk varken yeniden aktifleştirmeye izin verir", async () => {
    const { tx } = fakeTx({ activeUsers: 1, seatLimit: 3 })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", role: "usta", isActive: true })
  })

  test("son aktif sahibi pasifleştirmeyi reddeder; pasifleştirme koltuk istemez", async () => {
    const { tx } = fakeTx({ activeOwners: 1, activeUsers: 5, seatLimit: 1 })
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
      guardMemberActiveChangeTx(tx as any, { workshopId: "w1", role: "owner", isActive: false })
    ).rejects.toThrow("Son aktif sahibi")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- kısmi sahte işlem istemcisi
    await guardMemberActiveChangeTx(tx as any, { workshopId: "w1", role: "usta", isActive: false })
  })
})

describe("Technician eşitlemesi (#1491)", () => {
  test("pasifleştirme bağlı Technician'ı pasifleştirir", async () => {
    const { tx, calls } = fakeTx()
    await syncTechnicianActiveTx(tx, "t1", false)
    expect(calls.techUpdates).toEqual([{ where: { id: "t1" }, data: { isActive: false } }])
  })

  test("rol değişimi Technician.role alanını eşitler", async () => {
    const { tx, calls } = fakeTx()
    await syncTechnicianRoleTx(tx, "t1", "manager")
    expect(calls.techUpdates).toEqual([{ where: { id: "t1" }, data: { role: "servis_danismani" } }])
  })

  test("bağlı Technician yoksa dokunmaz", async () => {
    const { tx, calls } = fakeTx()
    await syncTechnicianActiveTx(tx, null, false)
    await syncTechnicianRoleTx(tx, null, "usta")
    expect(calls.techUpdates).toEqual([])
  })
})
