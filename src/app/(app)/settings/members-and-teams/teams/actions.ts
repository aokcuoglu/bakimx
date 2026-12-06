"use server"

import { gateOkFalse, resolveGate, type GateOkFalse } from "@/lib/action-gate-result"
import { Prisma } from "@prisma/client"
import { revalidatePath } from "next/cache"
import { z } from "zod/v4"
import { requireWritableFeatureWorkshop } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { UserFacingError, userErrorMessage } from "@/lib/user-error"
import { assertCanManageTeam, assertCanModifyMember } from "@/lib/rbac"
import { MEMBER_EDIT_FORBIDDEN, PERMISSIONS, ROLE_PERMISSIONS, canActOnMember, parsePermissions } from "@/lib/roles"
import { MemberTargetMissingError, guardMemberEditAsActorTx, lockWorkshopTx, readActorTx, writeMemberTx } from "@/lib/member-mutations"
import { assertCanEditTeam, assertCanGrantTeam } from "@/lib/workshop-teams"

const MEMBER_TARGET_MISSING = new MemberTargetMissingError().message

type Result = { ok: true; id?: string } | { ok: false; error: string } | GateOkFalse

const nameSchema = z.string().trim().min(2, "Ekip adı en az 2 karakter.").max(40, "Ekip adı en fazla 40 karakter.")

function revalidateTeams() {
  revalidatePath("/settings/members-and-teams/teams")
  revalidatePath("/settings/members-and-teams/members")
}

export async function saveWorkshopTeamAction(input: {
  id?: string
  name: string
  description: string
  permissions: string[]
}): Promise<Result> {
  const gate = await resolveGate(() => requireWritableFeatureWorkshop("team.manage", "team"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const name = nameSchema.safeParse(input.name)
    if (!name.success) return { ok: false, error: name.error.issues[0]?.message ?? "Geçersiz ekip adı." }
    const permissions = parsePermissions(input.permissions)
    if (permissions.length !== new Set(input.permissions).size || input.permissions.some((p) => !PERMISSIONS.includes(p as never))) {
      return { ok: false, error: "Listede olmayan bir yetki seçildi." }
    }
    assertCanGrantTeam(user, permissions)
    const description = input.description.trim().slice(0, 160) || null

    // İki dal da tek işlemde: Workshop kilidi, sonra aktörün GÜNCEL rolü ve ekip
    // izinleri (#1510); rütbe/izin kararı oturum anındaki değerlere değil kilit
    // altında okunanlara dayanır, eşzamanlı rol yükseltmesi/ekip atamasıyla yarışmaz (#1507).
    const id = await prisma.$transaction(async (tx) => {
      await lockWorkshopTx(tx, user.workshopId)
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      assertCanManageTeam(actor)
      assertCanGrantTeam(actor, permissions)
      if (input.id) {
        const existing = await tx.workshopTeam.findFirst({
          where: { id: input.id, workshopId: user.workshopId },
          select: { id: true, permissions: true, members: { select: { id: true, role: true } } },
        })
        if (!existing) throw new UserFacingError("Ekip bulunamadı.")
        assertCanEditTeam(
          actor,
          parsePermissions(existing.permissions),
          existing.members.filter((m) => m.id !== user.id).map((m) => m.role),
        )
        await tx.workshopTeam.update({
          where: { id: existing.id },
          data: { name: name.data, description, permissions },
        })
        return existing.id
      }
      const created = await tx.workshopTeam.create({
        data: {
          workshopId: user.workshopId,
          name: name.data,
          description,
          permissions,
        },
        select: { id: true },
      })
      return created.id
    })
    await AuditLogAction(
      user.workshopId,
      user.id,
      "WorkshopTeam",
      id ?? "new",
      input.id ? "team_updated" : "team_created",
      JSON.stringify({ name: name.data, permissions }),
    )
    revalidateTeams()
    return { ok: true, id }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: false, error: "Bu ekip adı zaten var." }
    }
    return { ok: false, error: userErrorMessage(error, "Ekip kaydedilemedi.") }
  }
}

export async function deleteWorkshopTeamAction(id: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableFeatureWorkshop("team.manage", "team"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    // Kabul/rol değişimi/ekip atama ile aynı Workshop kilidi: atama yolları da
    // kilidi alıp ekibin varlığını yeniden sınar, böylece silme ile atama
    // serileşir ve onDelete SetNull yeni teamId'yi silemez; sayım kilit altında yinelenir.
    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Workshop" WHERE id = ${user.workshopId} FOR UPDATE`
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      assertCanManageTeam(actor)
      const team = await tx.workshopTeam.findFirst({
        where: { id, workshopId: user.workshopId },
        select: { id: true, name: true, permissions: true, members: { select: { id: true, role: true } } },
      })
      if (!team) return "missing" as const
      const teamPermissions = parsePermissions(team.permissions)
      assertCanEditTeam(
        actor,
        teamPermissions,
        team.members.filter((m) => m.id !== user.id).map((m) => m.role),
      )
      if (team.members.length > 0) return "hasMembers" as const
      await tx.workshopTeam.delete({ where: { id: team.id } })
      await tx.auditLog.create({
        data: {
          workshopId: user.workshopId,
          actorUserId: user.id,
          entityType: "WorkshopTeam",
          entityId: team.id,
          action: "team_deleted",
          metadataJson: JSON.stringify({ id: team.id, name: team.name, permissions: teamPermissions }),
        },
      })
      return "deleted" as const
    })
    if (outcome === "missing") return { ok: false, error: "Ekip bulunamadı." }
    if (outcome === "hasMembers") return { ok: false, error: "Ekibi silmeden önce üyelerini taşıyın." }
    revalidateTeams()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: userErrorMessage(error, "Ekip silinemedi.") }
  }
}

export async function addTeamMembersAction(teamId: string, userIds: string[]): Promise<Result> {
  const gate = await resolveGate(() => requireWritableFeatureWorkshop("team.manage", "team"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    const team = await prisma.workshopTeam.findFirst({
      where: { id: teamId, workshopId: user.workshopId },
      select: { id: true, name: true, permissions: true },
    })
    if (!team) return { ok: false, error: "Ekip bulunamadı." }
    assertCanGrantTeam(user, parsePermissions(team.permissions))
    const ids = [...new Set(userIds)].filter((id) => id !== user.id)
    if (ids.length === 0) return { ok: false, error: "Eklenecek üye seçin." }
    const targets = await prisma.user.findMany({
      where: { id: { in: ids }, workshopId: user.workshopId, role: { not: "owner" } },
      select: { id: true, role: true },
    })
    if (targets.some((target) => !canActOnMember(user.role, target.role))) {
      return { ok: false, error: "Bu kullanıcıyı düzenleme yetkiniz yok." }
    }
    if (targets.length === 0) return { ok: false, error: "Eklenecek üye bulunamadı." }
    await prisma.$transaction(async (tx) => {
      await lockWorkshopTx(tx, user.workshopId)
      const actor = await readActorTx(tx, { workshopId: user.workshopId, actorId: user.id })
      assertCanManageTeam(actor)
      const stillThere = await tx.workshopTeam.findFirst({
        where: { id: team.id, workshopId: user.workshopId },
        select: { id: true, permissions: true },
      })
      if (!stillThere) throw new UserFacingError("Ekip bulunamadı.")
      assertCanGrantTeam(actor, parsePermissions(stillThere.permissions))
      // Rütbe kilit altında taze satırlardan yeniden sınanır (#1498).
      const fresh = await tx.user.findMany({
        where: { id: { in: targets.map((target) => target.id) }, workshopId: user.workshopId, role: { not: "owner" } },
        select: { id: true, role: true },
      })
      if (fresh.some((target) => !canActOnMember(actor.role, target.role))) {
        throw new UserFacingError(MEMBER_EDIT_FORBIDDEN)
      }
      if (fresh.length === 0) throw new UserFacingError("Eklenecek üye bulunamadı.")
      await tx.user.updateMany({
        where: { id: { in: fresh.map((target) => target.id) }, workshopId: user.workshopId },
        data: { teamId: team.id },
      })
      await tx.auditLog.createMany({
        data: fresh.map((target) => ({
          workshopId: user.workshopId,
          actorUserId: user.id,
          entityType: "User",
          entityId: target.id,
          action: "member_team_assigned",
          metadataJson: JSON.stringify({ teamId: team.id, teamName: team.name }),
        })),
      })
    })
    revalidateTeams()
    return { ok: true, id: team.id }
  } catch (error) {
    if (error instanceof MemberTargetMissingError) return { ok: false, error: MEMBER_TARGET_MISSING }
    return { ok: false, error: userErrorMessage(error, "Üyeler eklenemedi.") }
  }
}

export async function removeTeamMemberAction(teamId: string, userId: string): Promise<Result> {
  const gate = await resolveGate(() => requireWritableFeatureWorkshop("team.manage", "team"))
  if (!gate.ok) return gateOkFalse(gate.result)
  const { user } = gate.value
  try {
    assertCanManageTeam(user)
    if (userId === user.id) return { ok: false, error: "Kendinizi ekipten çıkaramazsınız." }
    const target = await prisma.user.findFirst({
      where: { id: userId, workshopId: user.workshopId, teamId },
      select: { id: true, role: true, team: { select: { name: true } } },
    })
    if (!target) return { ok: false, error: "Üye bu ekipte değil." }
    assertCanModifyMember(user.role, target.role)
    // teamId boşalınca üye statik rol matrisine düşer; o matris atayanı aşabilir.
    assertCanGrantTeam(user, ROLE_PERMISSIONS[target.role])
    await prisma.$transaction(async (tx) => {
      const { target: fresh, actor } = await guardMemberEditAsActorTx(tx, { workshopId: user.workshopId, userId: target.id, actorId: user.id })
      if (fresh.teamId !== teamId) throw new UserFacingError("Üye bu ekipte değil.")
      assertCanGrantTeam(actor, ROLE_PERMISSIONS[fresh.role])
      await writeMemberTx(tx, { workshopId: user.workshopId, userId: target.id, data: { teamId: null } })
    })
    await AuditLogAction(
      user.workshopId,
      user.id,
      "User",
      target.id,
      "member_team_removed",
      JSON.stringify({ teamId, teamName: target.team?.name ?? null }),
    )
    revalidateTeams()
    return { ok: true }
  } catch (error) {
    if (error instanceof MemberTargetMissingError) return { ok: false, error: MEMBER_TARGET_MISSING }
    return { ok: false, error: userErrorMessage(error, "Üye çıkarılamadı.") }
  }
}
