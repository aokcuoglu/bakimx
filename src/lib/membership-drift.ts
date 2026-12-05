import type { Prisma, UserRole } from "@prisma/client"

/**
 * #1443: ev atölyesi üyeliği (`membership.workshopId = user.workshopId`) ile
 * `User.role` / `User.isActive` arasındaki kayma. Prisma iki tablonun
 * sütunlarını `where`de kıyaslayamaz; satırlar kimlik + değerlerle okunur,
 * kayma burada saf işlevle seçilir. Başka atölyelerin (şube) üyelikleri
 * kasıtlı olarak seçilmez: orada `User` değerleri esas değildir.
 */
export const MEMBERSHIP_DRIFT_QUERY = {
  select: {
    id: true,
    userId: true,
    workshopId: true,
    role: true,
    isActive: true,
    user: { select: { workshopId: true, role: true, isActive: true } },
  },
  orderBy: { id: "asc" },
} as const satisfies Prisma.WorkshopMembershipFindManyArgs

export type MembershipDriftRow = {
  id: string
  userId: string
  workshopId: string
  role: UserRole
  isActive: boolean
  user: { workshopId: string; role: UserRole; isActive: boolean }
}

export type MembershipDrift = {
  id: string
  userId: string
  workshopId: string
  from: { role: UserRole; isActive: boolean }
  to: { role: UserRole; isActive: boolean }
}

export function selectMembershipDrift(rows: readonly MembershipDriftRow[]): MembershipDrift[] {
  return rows
    .filter((r) => r.workshopId === r.user.workshopId && (r.role !== r.user.role || r.isActive !== r.user.isActive))
    .map((r) => ({
      id: r.id,
      userId: r.userId,
      workshopId: r.workshopId,
      from: { role: r.role, isActive: r.isActive },
      to: { role: r.user.role, isActive: r.user.isActive },
    }))
}
