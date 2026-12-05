import type { Prisma, UserRole } from "@prisma/client"
import { technicianRoleForUser } from "@/lib/personnel"
import { assertSeatAvailableTx } from "@/lib/rbac"

/**
 * Üye rolü / aktifliği değiştiren işlemlerin ortak değişmezleri (#1491).
 * Atölye tarafı (`settings/team/actions.ts`) ve yönetim konsolu
 * (`admin/actions.ts`) aynı yardımcıları çağırır; ikisi ayrışırsa konsol
 * Technician eşitlemesini, koltuk sınırını ve sahip kilidini sessizce atlar.
 * Hepsi bir `$transaction` İÇİNDE çağrılır.
 */

type LockTx = Pick<Prisma.TransactionClient, "$queryRaw">
type OwnerCountTx = { user: { count(args: { where: { workshopId: string; role: "owner"; isActive: true } }): Promise<number> } }
type TechnicianTx = {
  technician: { update(args: { where: { id: string }; data: { role: ReturnType<typeof technicianRoleForUser> } | { isActive: boolean } }): Promise<unknown> }
}

/** Sahip/koltuk değişikliklerini tek kaynakta (Workshop satırı) sıraya dizer. */
export async function lockWorkshopTx(tx: LockTx, workshopId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${workshopId} FOR UPDATE`
}

async function assertNotLastActiveOwnerTx(tx: OwnerCountTx, workshopId: string, message: string): Promise<void> {
  const activeOwners = await tx.user.count({ where: { workshopId, role: "owner", isActive: true } })
  if (activeOwners <= 1) throw new Error(message)
}

/**
 * Rol değişimi kapısı: atölye satırını kilitler, sahibi düşürüyorsa son aktif
 * sahip olmadığını işlem içinde doğrular. `targetIsActive: false` olan (zaten
 * sayılmayan) sahip için sayım atlanır.
 */
export async function guardMemberRoleChangeTx(
  tx: LockTx & OwnerCountTx,
  args: { workshopId: string; currentRole: UserRole; newRole: UserRole; targetIsActive?: boolean }
): Promise<void> {
  await lockWorkshopTx(tx, args.workshopId)
  if (args.currentRole === "owner" && args.newRole !== "owner" && (args.targetIsActive ?? true)) {
    await assertNotLastActiveOwnerTx(tx, args.workshopId, "Son sahibi düşüremezsiniz. Önce başka bir sahip atayın.")
  }
}

/**
 * Aktiflik değişimi kapısı: atölye satırını kilitler; pasifleştirmede son aktif
 * sahibi korur, yeniden aktifleştirmede koltuk sınırını uygular
 * (`SeatLimitError`).
 */
export async function guardMemberActiveChangeTx(
  tx: LockTx & OwnerCountTx & Parameters<typeof assertSeatAvailableTx>[0],
  args: { workshopId: string; role: UserRole; isActive: boolean }
): Promise<void> {
  await lockWorkshopTx(tx, args.workshopId)
  if (!args.isActive && args.role === "owner") {
    await assertNotLastActiveOwnerTx(tx, args.workshopId, "Son aktif sahibi devre dışı bırakamazsınız.")
  }
  if (args.isActive) await assertSeatAvailableTx(tx, args.workshopId)
}

/** Bağlı Technician satırının rolünü kullanıcı rolüyle eşitler (yoksa no-op). */
export async function syncTechnicianRoleTx(tx: TechnicianTx, technicianId: string | null, role: UserRole): Promise<void> {
  if (!technicianId) return
  await tx.technician.update({ where: { id: technicianId }, data: { role: technicianRoleForUser(role) } })
}

/** Bağlı Technician satırının aktifliğini kullanıcıyla eşitler (yoksa no-op). */
export async function syncTechnicianActiveTx(tx: TechnicianTx, technicianId: string | null, isActive: boolean): Promise<void> {
  if (!technicianId) return
  await tx.technician.update({ where: { id: technicianId }, data: { isActive } })
}
