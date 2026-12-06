import type { Prisma } from "@prisma/client"

/**
 * #1512: #1504'ten önce kapatılmış şubelerden, kullanıcıda kapalı şubeye ait
 * ekip/personel bağı kalmış olabilir. Tanım `planBranchCloseStaleLinks` ile aynı
 * (satır kapanan şubeye ait, kullanıcı `workshopId`si başka); burada tek tek şube
 * yerine tüm kapalı şubeler taranır. Çıktı yalnız kimlik taşır (repo public).
 */
export const STALE_BRANCH_LINK_QUERY = {
  where: {
    OR: [
      { team: { workshop: { closedAt: { not: null } } } },
      { technician: { workshop: { closedAt: { not: null } } } },
    ],
  },
  select: {
    id: true,
    workshopId: true,
    isActive: true,
    teamId: true,
    team: { select: { workshopId: true, workshop: { select: { closedAt: true } } } },
    technicianId: true,
    technician: { select: { workshopId: true, workshop: { select: { closedAt: true } } } },
  },
  orderBy: { id: "asc" },
} as const satisfies Prisma.UserFindManyArgs

type LinkedRow = { workshopId: string; workshop: { closedAt: Date | null } } | null

export type StaleBranchLinkRow = {
  id: string
  workshopId: string
  isActive: boolean
  teamId: string | null
  team: LinkedRow
  technicianId: string | null
  technician: LinkedRow
}

export type StaleTeamLink = { userId: string; userWorkshopId: string; isActive: boolean; teamId: string; branchId: string }
export type StaleTechnicianLink = { userId: string; userWorkshopId: string; isActive: boolean; technicianId: string; branchId: string }

const isStale = (userWorkshopId: string, link: LinkedRow): link is NonNullable<LinkedRow> =>
  link !== null && link.workshop.closedAt !== null && link.workshopId !== userWorkshopId

export function selectStaleBranchLinks(rows: readonly StaleBranchLinkRow[]): {
  teams: StaleTeamLink[]
  technicians: StaleTechnicianLink[]
} {
  const teams: StaleTeamLink[] = []
  const technicians: StaleTechnicianLink[] = []
  for (const r of rows) {
    if (r.teamId && isStale(r.workshopId, r.team)) {
      teams.push({ userId: r.id, userWorkshopId: r.workshopId, isActive: r.isActive, teamId: r.teamId, branchId: r.team.workshopId })
    }
    if (r.technicianId && isStale(r.workshopId, r.technician)) {
      technicians.push({ userId: r.id, userWorkshopId: r.workshopId, isActive: r.isActive, technicianId: r.technicianId, branchId: r.technician.workshopId })
    }
  }
  return { teams, technicians }
}
