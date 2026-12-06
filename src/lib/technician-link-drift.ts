import type { Prisma } from "@prisma/client"

/**
 * #1500: bir Technician satırı tek kullanıcıya bağlı olmalı; şemada tekil dizin
 * henüz yok, bu yüzden çift bağlar ve atölye dışı bağlar salt-okunur raporlanır.
 * Çıktı yalnız kimlik taşır (repo public; ad/e-posta/telefon basılmaz).
 */
export const TECHNICIAN_LINK_QUERY = {
  where: { technicianId: { not: null } },
  select: {
    id: true,
    workshopId: true,
    technicianId: true,
    technician: { select: { workshopId: true } },
  },
  orderBy: { id: "asc" },
} as const satisfies Prisma.UserFindManyArgs

export type TechnicianLinkRow = {
  id: string
  workshopId: string
  technicianId: string | null
  technician: { workshopId: string } | null
}

export type DuplicateTechnicianLink = { technicianId: string; userIds: string[] }
export type CrossWorkshopTechnicianLink = { userId: string; userWorkshopId: string; technicianId: string; technicianWorkshopId: string }

export function selectTechnicianLinkIssues(rows: readonly TechnicianLinkRow[]): {
  duplicates: DuplicateTechnicianLink[]
  crossWorkshop: CrossWorkshopTechnicianLink[]
} {
  const byTechnician = new Map<string, string[]>()
  const crossWorkshop: CrossWorkshopTechnicianLink[] = []
  for (const r of rows) {
    if (!r.technicianId) continue
    byTechnician.set(r.technicianId, [...(byTechnician.get(r.technicianId) ?? []), r.id])
    if (r.technician && r.technician.workshopId !== r.workshopId) {
      crossWorkshop.push({
        userId: r.id,
        userWorkshopId: r.workshopId,
        technicianId: r.technicianId,
        technicianWorkshopId: r.technician.workshopId,
      })
    }
  }
  const duplicates = [...byTechnician.entries()]
    .filter(([, userIds]) => userIds.length > 1)
    .map(([technicianId, userIds]) => ({ technicianId, userIds }))
  return { duplicates, crossWorkshop }
}
