import type { Prisma, UserRole } from "@prisma/client"
import { prisma } from "@/lib/db"

export type MembershipWorkshopSummary = {
  id: string
  name: string
  city: string
  loginCode: string
  organizationId: string | null
  planTier: string
  logoUrl: string | null
}

export type UserMembership = {
  workshopId: string
  role: UserRole
  isActive: boolean
  workshop: MembershipWorkshopSummary
}

const MEMBERSHIP_WORKSHOP_SELECT = {
  id: true,
  name: true,
  city: true,
  loginCode: true,
  organizationId: true,
  planTier: true,
  logoUrl: true,
} as const satisfies Prisma.WorkshopSelect

/** Active memberships for the switcher, ordered by workshop name. */
export async function listUserMemberships(userId: string): Promise<UserMembership[]> {
  const rows = await prisma.workshopMembership.findMany({
    // #1176: kapatılmış şube seçicide görünmez.
    where: { userId, isActive: true, workshop: { kind: "customer", closedAt: null } },
    select: {
      workshopId: true,
      role: true,
      isActive: true,
      workshop: { select: MEMBERSHIP_WORKSHOP_SELECT },
    },
    orderBy: { workshop: { name: "asc" } },
  })
  return rows
}

export async function findActiveMembership(userId: string, workshopId: string) {
  return prisma.workshopMembership.findFirst({
    where: { userId, workshopId, isActive: true, workshop: { closedAt: null } },
    select: {
      id: true,
      role: true,
      workshopId: true,
      workshop: {
        select: {
          ...MEMBERSHIP_WORKSHOP_SELECT,
          approvalStatus: true,
          kind: true,
        },
      },
    },
  })
}

/**
 * Guarantee the user keeps a seat in a workshop they already act in, without
 * touching `User.workshopId`. Creates the row only when missing and never
 * re-activates or re-roles an existing one. Branch creation calls this for the
 * source workshop so the switcher can always return to it (#900).
 */
export async function ensureMembership(input: {
  userId: string
  workshopId: string
  role: UserRole
  tx?: Prisma.TransactionClient
}) {
  const db = input.tx ?? prisma
  await db.workshopMembership.upsert({
    where: { userId_workshopId: { userId: input.userId, workshopId: input.workshopId } },
    create: {
      userId: input.userId,
      workshopId: input.workshopId,
      role: input.role,
      isActive: true,
    },
    update: {},
  })
}

type MembershipDb = Prisma.TransactionClient | typeof prisma

/**
 * #1443: `User.role` bir atölyedeki rolü değiştirdiğinde o atölyenin üyeliği de
 * aynı işlemde güncellenir; yoksa şube geçişi (`activateWorkshopForUser`) bayat
 * üyelik rolünü `User.role`'e geri yazıp düşürülmüş yetkiyi geri getirir.
 * `updateMany`: satır yoksa no-op (üyelik yalnız şube akışlarında yaratılır,
 * `ensureMembership`; burada yaratmak yetki üretmek olurdu) ve her zaman
 * `workshopId` ile kapsamlıdır.
 */
export async function syncMembershipRole(
  db: MembershipDb,
  input: { userId: string; workshopId: string; role: UserRole }
) {
  await db.workshopMembership.updateMany({
    where: { userId: input.userId, workshopId: input.workshopId },
    data: { role: input.role },
  })
}

/** Üyeliğin `isActive`'ini `User.isActive` değişimiyle aynı işlemde eşitler (#1443). */
export async function syncMembershipActive(
  db: MembershipDb,
  input: { userIds: string[]; workshopId: string; isActive: boolean }
) {
  if (input.userIds.length === 0) return
  await db.workshopMembership.updateMany({
    where: { userId: { in: input.userIds }, workshopId: input.workshopId },
    data: { isActive: input.isActive },
  })
}

/** Upsert membership and mirror User.workshopId/role (last-active). */
export async function activateWorkshopForUser(input: {
  userId: string
  workshopId: string
  role: UserRole
  tx?: Prisma.TransactionClient
}) {
  const db = input.tx ?? prisma
  await db.workshopMembership.upsert({
    where: { userId_workshopId: { userId: input.userId, workshopId: input.workshopId } },
    create: {
      userId: input.userId,
      workshopId: input.workshopId,
      role: input.role,
      isActive: true,
    },
    update: { role: input.role, isActive: true },
  })
  await db.user.update({
    where: { id: input.userId },
    data: { workshopId: input.workshopId, role: input.role },
  })
}

export { canCreateBranch } from "@/lib/can-create-branch"
