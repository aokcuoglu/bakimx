import { prisma } from "@/lib/db"

/**
 * Oturum çerezinin işaret ettiği şube kapatılmış mı (#1210)? `getCurrentUser`
 * kapalı şubeyi sessizce ev atölyesine düşürdüğü için çerezin bayatlığı yalnız
 * buradan görülür. Üyelik şartı tenant izolasyonunu korur: başkasının şubesi sorulamaz.
 */
export async function isSessionBranchClosed(userId: string, sessionWorkshopId: string): Promise<boolean> {
  const row = await prisma.workshopMembership.findFirst({
    where: { userId, workshopId: sessionWorkshopId, workshop: { closedAt: { not: null } } },
    select: { id: true },
  })
  return row !== null
}
