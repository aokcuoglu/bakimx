import type { Prisma, UserRole } from "@prisma/client"
import { technicianRoleForUser } from "@/lib/personnel"
import { assertCanAssignRole, assertCanManageTeam, assertCanModifyMember, assertSeatAvailableTx } from "@/lib/rbac"
import { MEMBER_EDIT_FORBIDDEN, resolveTeamPermissions, type Permission } from "@/lib/roles"
import { UserFacingError } from "@/lib/user-error"

/**
 * Üye rolü / aktifliği değiştiren işlemlerin ortak değişmezleri (#1491).
 * Atölye tarafı (`settings/team/actions.ts`) ve yönetim konsolu
 * (`admin/actions.ts`) aynı yardımcıları çağırır; ikisi ayrışırsa konsol
 * Technician eşitlemesini, koltuk sınırını ve sahip kilidini sessizce atlar.
 * Hepsi bir `$transaction` İÇİNDE çağrılır.
 */

type LockTx = Pick<Prisma.TransactionClient, "$queryRaw">
type TargetRow = {
  role: UserRole
  isActive: boolean
  technicianId: string | null
  teamId: string | null
  email: string | null
  username: string | null
}
type MemberTx = LockTx & {
  user: {
    count(args: { where: { workshopId: string; role: "owner"; isActive: true } }): Promise<number>
    findFirst(args: { where: { id: string; workshopId: string }; select: { role: true; isActive: true; technicianId: true; teamId: true; email: true; username: true } }): Promise<TargetRow | null>
  }
}
/** Aktörün bu atölyedeki güncel rolünü okumak için en küçük yüzey (#1507). */
type ActorTx = {
  user: {
    findFirst(args: {
      where: { id: string; isActive: true }
      select: { role: true; workshopId: true; team: { select: { workshopId: true; permissions: true } } }
    }): Promise<{ role: UserRole; workshopId: string; team?: { workshopId: string; permissions: readonly string[] } | null } | null>
  }
  workshopMembership: {
    findFirst(args: { where: { userId: string; workshopId: string; isActive: true }; select: { role: true } }): Promise<{ role: UserRole } | null>
  }
}
type TechnicianTx = {
  technician: {
    updateMany(args: {
      where: {
        id: string
        workshopId: string
        linkedUsers?: { none: { id: { not: string }; isActive?: true } }
      }
      data: { role: ReturnType<typeof technicianRoleForUser> } | { isActive: boolean }
    }): Promise<unknown>
    findFirst(args: {
      where: { id: string; workshopId: string }
      select: { id: true; linkedUsers: { where: { id: { not: string } }; select: { id: true }; take: 1 } }
    }): Promise<{ id: string; linkedUsers: { id: string }[] } | null>
  }
}

/** Son aktif sahibi düşürme/pasifleştirme girişimi. Mesaj atölye tarafı içindir; konsol kendi dilini `kind`dan kurar. */
export class LastActiveOwnerError extends Error {
  readonly kind: "demote" | "deactivate"
  constructor(kind: "demote" | "deactivate") {
    super(kind === "demote" ? "Son sahibi düşüremezsiniz. Önce başka bir sahip atayın." : "Son aktif sahibi devre dışı bırakamazsınız.")
    this.name = "LastActiveOwnerError"
    this.kind = kind
  }
}

/** Hedef kullanıcı kilit altında bu atölyede bulunamadı (silinmiş ya da şube geçişiyle taşınmış). */
export class MemberTargetMissingError extends Error {
  constructor() {
    super("Kullanıcı bulunamadı.")
    this.name = "MemberTargetMissingError"
  }
}

/** Bağlanmak istenen Technician satırı bu atölyede yok ya da başka bir kullanıcıya bağlı (#1500). */
export class TechnicianLinkError extends Error {
  readonly kind: "missing" | "taken"
  constructor(kind: "missing" | "taken") {
    super(kind === "missing" ? "Bu teknisyen bulunamadı." : "Bu personel kaydı başka bir kullanıcıya bağlı.")
    this.name = "TechnicianLinkError"
    this.kind = kind
  }
}

/** Sahip/koltuk değişikliklerini tek kaynakta (Workshop satırı) sıraya dizer. */
export async function lockWorkshopTx(tx: LockTx, workshopId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${workshopId} FOR UPDATE`
}

async function assertNotLastActiveOwnerTx(tx: MemberTx, workshopId: string, kind: "demote" | "deactivate"): Promise<void> {
  const activeOwners = await tx.user.count({ where: { workshopId, role: "owner", isActive: true } })
  if (activeOwners <= 1) throw new LastActiveOwnerError(kind)
}

/**
 * Kilit ALTINDA hedefin güncel halini okur: karar bayat okumaya dayanmaz.
 * `User.workshopId` şube geçişinde taşınır; okuma atölyeyle kapsanır. Atölye kilidi
 * yalnız BU atölyedeki eşzamanlı değişiklikleri sıraya dizer; şube geçişi hedef
 * atölyeyi kilitler, yani okuma ile yazma arasında kullanıcı taşınabilir. Bu yüzden
 * yazım `writeMemberTx` ile (`where: { id, workshopId }`) yapılır.
 */
async function readTargetTx(tx: MemberTx, workshopId: string, userId: string): Promise<TargetRow> {
  const row = await tx.user.findFirst({ where: { id: userId, workshopId }, select: { role: true, isActive: true, technicianId: true, teamId: true, email: true, username: true } })
  if (!row) throw new MemberTargetMissingError()
  return row
}

/**
 * Kilit altındaki okumadan sonra kullanıcı satırını atölye süzgeciyle yazar;
 * satır bu arada başka atölyeye taşındıysa (eşleşme 0) `MemberTargetMissingError`.
 */
export async function writeMemberTx(
  tx: { user: { updateMany(args: { where: { id: string; workshopId: string }; data: Prisma.UserUncheckedUpdateManyInput }): Promise<{ count: number }> } },
  args: { workshopId: string; userId: string; data: Prisma.UserUncheckedUpdateManyInput }
): Promise<void> {
  const { count } = await tx.user.updateMany({ where: { id: args.userId, workshopId: args.workshopId }, data: args.data })
  if (count === 0) throw new MemberTargetMissingError()
}

/**
 * Kilit altında okunan aktör (#1510): rol VE ekip izinleri. `actorCan` ekip
 * izinleri varsa onları kullanır; yalnız rol taze olsaydı rütbesi/ekibi daraltılan
 * müdür oturum anındaki izin kümesiyle geçerdi.
 */
export type LockedActor = { role: UserRole; teamPermissions: Permission[] | null }

/**
 * Kilit altında okunan rol + ekip izinlerinden aktörü kurar. Ekip izinleri
 * `resolveTeamPermissions` ile çözülür (auth.ts ve `assertInviterCanStillGrant`
 * ile aynı kural: başka atölyenin ekibi yalnız kısıtlar, #1499).
 */
export function actorWithLockedRole(
  role: UserRole,
  team: { workshopId: string; permissions: readonly string[] } | null | undefined,
  workshopId: string,
): LockedActor {
  return { role, teamPermissions: resolveTeamPermissions(team, workshopId, role) }
}

/**
 * Üyeye tek alanlık işlem kapısı (şifre sıfırlama, ekip, personel bağlantısı,
 * e-posta…): kilit, aktörün güncel rolü + ekip izinleri, hedefin taze satırı,
 * rütbe ve `team.manage` kontrolü. Oturumdaki rol/izin yerine okunanlar kullanılır;
 * eşzamanlı rol yükseltmesi (hedef) ya da rütbe/ekip düşürmesi (aktör) ile yarışan
 * işlem eski karar ile yazamaz (#1507, #1510).
 */
export async function guardMemberEditAsActorTx(
  tx: MemberTx & ActorTx,
  args: { workshopId: string; userId: string; actorId: string }
): Promise<{ target: TargetRow; actor: LockedActor }> {
  await lockWorkshopTx(tx, args.workshopId)
  const actor = await readActorTx(tx, { workshopId: args.workshopId, actorId: args.actorId })
  const target = await readTargetTx(tx, args.workshopId, args.userId)
  assertCanModifyMember(actor.role, target.role)
  assertCanManageTeam(actor)
  return { target, actor }
}

/**
 * Aktörün bu atölyedeki GÜNCEL rolü ve ekip izinleri (#1507, #1510) —
 * `resolveCurrentUser` (auth.ts) ve `assertInviterCanStillGrant` ile aynı kural:
 * `User.workshopId` aynası bu atölyeyse kullanıcı rolü, değilse etkin üyelik rolü.
 * Aktör pasifse ya da bu atölyede etkin üyeliği yoksa `MEMBER_EDIT_FORBIDDEN`.
 * Kilit altında çağrılır: oturumdaki değerler, işlem başladıktan sonra yapılan
 * rütbe/ekip düşürmesini görmez.
 */
export async function readActorTx(
  tx: ActorTx,
  args: { workshopId: string; actorId: string }
): Promise<LockedActor> {
  const actor = await tx.user.findFirst({
    where: { id: args.actorId, isActive: true },
    select: { role: true, workshopId: true, team: { select: { workshopId: true, permissions: true } } },
  })
  if (!actor) throw new UserFacingError(MEMBER_EDIT_FORBIDDEN)
  if (actor.workshopId === args.workshopId) return actorWithLockedRole(actor.role, actor.team, args.workshopId)
  const membership = await tx.workshopMembership.findFirst({
    where: { userId: args.actorId, workshopId: args.workshopId, isActive: true },
    select: { role: true },
  })
  if (!membership) throw new UserFacingError(MEMBER_EDIT_FORBIDDEN)
  return actorWithLockedRole(membership.role, actor.team, args.workshopId)
}

/** Son aktif sahip korumasının rol değişimi yarısı; konsol ve atölye yolu ortak. */
async function assertRoleChangeAllowedTx(tx: MemberTx, workshopId: string, target: TargetRow, newRole: UserRole): Promise<void> {
  if (target.role === "owner" && newRole !== "owner" && target.isActive) {
    await assertNotLastActiveOwnerTx(tx, workshopId, "demote")
  }
}

/** Aktiflik değişiminin ortak değişmezleri: son aktif sahip + koltuk sınırı. */
async function assertActiveChangeAllowedTx(
  tx: MemberTx & Parameters<typeof assertSeatAvailableTx>[0],
  workshopId: string,
  target: TargetRow,
  isActive: boolean
): Promise<void> {
  if (!isActive && target.role === "owner" && target.isActive) {
    await assertNotLastActiveOwnerTx(tx, workshopId, "deactivate")
  }
  if (isActive && !target.isActive) await assertSeatAvailableTx(tx, workshopId)
}

/**
 * Konsol yolu: rol değişimi kapısı. Atölye satırını kilitler, hedefi kilit
 * altında yeniden okur, sahibi düşürüyorsa son aktif sahip olmadığını doğrular.
 * Aktör yoktur; atölye tarafı `guardMemberRoleChangeAsActorTx` kullanır. Güncel satırı döner.
 */
export async function guardMemberRoleChangeTx(
  tx: MemberTx,
  args: { workshopId: string; userId: string; newRole: UserRole }
): Promise<TargetRow> {
  await lockWorkshopTx(tx, args.workshopId)
  const target = await readTargetTx(tx, args.workshopId, args.userId)
  await assertRoleChangeAllowedTx(tx, args.workshopId, target, args.newRole)
  return target
}

/**
 * Atölye yolu: kilit, aktörün güncel rolü/izinleri, hedef, `assertCanModifyMember`,
 * `assertCanAssignRole(yeni rol)`, `team.manage`, son aktif sahip (#1510).
 */
export async function guardMemberRoleChangeAsActorTx(
  tx: MemberTx & ActorTx,
  args: { workshopId: string; userId: string; newRole: UserRole; actorId: string }
): Promise<{ target: TargetRow; actor: LockedActor }> {
  const { target, actor } = await guardMemberEditAsActorTx(tx, args)
  assertCanAssignRole(actor.role, args.newRole)
  await assertRoleChangeAllowedTx(tx, args.workshopId, target, args.newRole)
  return { target, actor }
}

/**
 * Konsol yolu: aktiflik değişimi kapısı. Pasifleştirmede son aktif sahibi korur,
 * yeniden aktifleştirmede koltuk sınırını uygular (`SeatLimitError`). Aktör yoktur;
 * atölye tarafı `guardMemberActiveChangeAsActorTx` kullanır. Güncel satırı döner.
 */
export async function guardMemberActiveChangeTx(
  tx: MemberTx & Parameters<typeof assertSeatAvailableTx>[0],
  args: { workshopId: string; userId: string; isActive: boolean }
): Promise<TargetRow> {
  await lockWorkshopTx(tx, args.workshopId)
  const target = await readTargetTx(tx, args.workshopId, args.userId)
  await assertActiveChangeAllowedTx(tx, args.workshopId, target, args.isActive)
  return target
}

/** Atölye yolu: aktiflik kapısı, aktör rolü/izinleri kilit altında (#1510). */
export async function guardMemberActiveChangeAsActorTx(
  tx: MemberTx & ActorTx & Parameters<typeof assertSeatAvailableTx>[0],
  args: { workshopId: string; userId: string; isActive: boolean; actorId: string }
): Promise<{ target: TargetRow; actor: LockedActor }> {
  const { target, actor } = await guardMemberEditAsActorTx(tx, args)
  await assertActiveChangeAllowedTx(tx, args.workshopId, target, args.isActive)
  return { target, actor }
}

/**
 * Bir Technician satırı tek kullanıcıya bağlanabilir (#1500). Satır bu atölyede
 * olmalı; başka (herhangi bir atölyedeki) kullanıcıya bağlıysa reddedilir.
 * Aynı kullanıcıyı yeniden bağlamak geçer. `lockWorkshopTx` SONRASI çağrılmalı.
 */
export async function assertTechnicianLinkableTx(
  tx: TechnicianTx,
  args: { workshopId: string; technicianId: string; userId: string }
): Promise<void> {
  const row = await tx.technician.findFirst({
    where: { id: args.technicianId, workshopId: args.workshopId },
    select: { id: true, linkedUsers: { where: { id: { not: args.userId } }, select: { id: true }, take: 1 } },
  })
  if (!row) throw new TechnicianLinkError("missing")
  if (row.linkedUsers.length > 0) throw new TechnicianLinkError("taken")
}

/**
 * Bağlı Technician satırının rolünü kullanıcı rolüyle eşitler (yoksa no-op). Satır başka kullanıcıyla paylaşılıyorsa (#1500) yazılmaz.
 * Şube oturumları ev atölyesinin `technicianId`'sini taşımaz (#1500); satır
 * başka atölyeye aitse `workshopId` filtresi yüzünden dokunulmaz.
 */
export async function syncTechnicianRoleTx(
  tx: TechnicianTx,
  args: { workshopId: string; technicianId: string | null; userId: string; role: UserRole }
): Promise<void> {
  if (!args.technicianId) return
  await tx.technician.updateMany({
    where: { id: args.technicianId, workshopId: args.workshopId, linkedUsers: { none: { id: { not: args.userId } } } },
    data: { role: technicianRoleForUser(args.role) },
  })
}

/**
 * Bağlı Technician satırının aktifliğini kullanıcıyla eşitler (yoksa/başka atölyeyse no-op).
 * Pasifleştirme, satırı başka AKTİF bir kullanıcı da kullanıyorsa atlanır (#1500;
 * billing/activate.ts ile aynı anlam); yeniden etkinleştirme her zaman yazılır.
 */
export async function syncTechnicianActiveTx(
  tx: TechnicianTx,
  args: { workshopId: string; technicianId: string | null; userId: string; isActive: boolean }
): Promise<void> {
  if (!args.technicianId) return
  await tx.technician.updateMany({
    where: {
      id: args.technicianId,
      workshopId: args.workshopId,
      ...(args.isActive ? {} : { linkedUsers: { none: { id: { not: args.userId }, isActive: true as const } } }),
    },
    data: { isActive: args.isActive },
  })
}
