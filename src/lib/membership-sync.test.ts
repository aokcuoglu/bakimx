import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import type { Prisma, UserRole } from "@prisma/client"
import { activateWorkshopForUser, syncMembershipActive, syncMembershipRole } from "@/lib/membership"

type M = { userId: string; workshopId: string; role: UserRole; isActive: boolean }
type U = { id: string; workshopId: string; role: UserRole; isActive: boolean }

/** Bellek içi sahte: yalnız bu testin dokunduğu Prisma yüzeyi. */
function fakeDb(memberships: M[], users: U[]) {
  const tx = {
    workshopMembership: {
      updateMany: async ({ where, data }: { where: { userId: string | { in: string[] }; workshopId: string }; data: Partial<M> }) => {
        let count = 0
        for (const m of memberships) {
          const idOk = typeof where.userId === "string" ? m.userId === where.userId : where.userId.in.includes(m.userId)
          if (idOk && m.workshopId === where.workshopId) {
            Object.assign(m, data)
            count++
          }
        }
        return { count }
      },
      upsert: async ({ where, create, update }: { where: { userId_workshopId: { userId: string; workshopId: string } }; create: M; update: Partial<M> }) => {
        const k = where.userId_workshopId
        const m = memberships.find((x) => x.userId === k.userId && x.workshopId === k.workshopId)
        if (m) Object.assign(m, update)
        else memberships.push({ ...create })
      },
    },
    user: {
      update: async ({ where, data }: { where: { id: string }; data: Partial<U> }) => {
        Object.assign(users.find((u) => u.id === where.id)!, data)
      },
    },
  }
  return tx as unknown as Prisma.TransactionClient
}

/** `/api/branches/switch`: üyelikteki rolü okur, `activateWorkshopForUser`a verir. */
async function switchTo(tx: Prisma.TransactionClient, memberships: M[], userId: string, workshopId: string) {
  const m = memberships.find((x) => x.userId === userId && x.workshopId === workshopId && x.isActive)!
  await activateWorkshopForUser({ userId, workshopId, role: m.role, tx })
}

describe("üyelik rol senkronu (#1443)", () => {
  test("rol düşür → şube değiştir → geri dön: rol düşük kalır", async () => {
    const memberships: M[] = [
      { userId: "a", workshopId: "w1", role: "owner", isActive: true },
      { userId: "a", workshopId: "w2", role: "owner", isActive: true },
    ]
    const users: U[] = [{ id: "a", workshopId: "w1", role: "owner", isActive: true }]
    const tx = fakeDb(memberships, users)

    // ekip ayarları: User.role + üyelik aynı işlemde
    await tx.user.update({ where: { id: "a" }, data: { role: "technician" } })
    await syncMembershipRole(tx, { userId: "a", workshopId: "w1", role: "technician" })

    await switchTo(tx, memberships, "a", "w2")
    await switchTo(tx, memberships, "a", "w1")
    expect(users[0].role).toBe("technician")
  })

  test("düzeltmesiz davranış: üyelik güncellenmezse yetki geri gelir (testin dişi var)", async () => {
    const memberships: M[] = [{ userId: "a", workshopId: "w1", role: "owner", isActive: true }]
    const users: U[] = [{ id: "a", workshopId: "w1", role: "owner", isActive: true }]
    const tx = fakeDb(memberships, users)
    await tx.user.update({ where: { id: "a" }, data: { role: "technician" } })
    await switchTo(tx, memberships, "a", "w1")
    expect(users[0].role).toBe("owner")
  })

  test("yükseltme üyeliğe de yazılır, başka atölyenin üyeliğine dokunmaz", async () => {
    const memberships: M[] = [
      { userId: "a", workshopId: "w1", role: "technician", isActive: true },
      { userId: "a", workshopId: "w2", role: "technician", isActive: true },
    ]
    const tx = fakeDb(memberships, [])
    await syncMembershipRole(tx, { userId: "a", workshopId: "w1", role: "manager" })
    expect(memberships.map((m) => m.role)).toEqual(["manager", "technician"])
  })

  test("üyelik yoksa no-op (satır yaratılmaz)", async () => {
    const memberships: M[] = []
    const tx = fakeDb(memberships, [])
    await syncMembershipRole(tx, { userId: "a", workshopId: "w1", role: "manager" })
    await syncMembershipActive(tx, { userIds: ["a"], workshopId: "w1", isActive: false })
    expect(memberships).toEqual([])
  })

  test("devre dışı bırakma yalnız o atölyenin üyeliğini pasifler", async () => {
    const memberships: M[] = [
      { userId: "a", workshopId: "w1", role: "technician", isActive: true },
      { userId: "b", workshopId: "w1", role: "technician", isActive: true },
      { userId: "a", workshopId: "w2", role: "technician", isActive: true },
    ]
    const tx = fakeDb(memberships, [])
    await syncMembershipActive(tx, { userIds: ["a"], workshopId: "w1", isActive: false })
    expect(memberships.map((m) => m.isActive)).toEqual([false, true, true])
  })
})

describe("yazıcılar senkron çağırır (#1443)", () => {
  const read = (p: string) => readFileSync(p, "utf8")
  test("ekip ayarları rol + aktiflik", () => {
    const src = read("src/app/(app)/settings/team/actions.ts")
    expect(src).toContain("syncMembershipRole(tx,")
    expect(src).toContain("syncMembershipActive(tx,")
  })
  test("admin rol + aktiflik", () => {
    const src = read("src/app/admin/actions.ts")
    expect(src).toContain("syncMembershipRole(tx,")
    expect(src).toContain("syncMembershipActive(tx,")
  })
  test("koltuk düşüşü (billing activate)", () => {
    expect(read("src/lib/billing/activate.ts")).toContain("syncMembershipActive(tx,")
  })
})
