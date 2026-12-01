import { getSession } from "@/lib/session"
import type { SessionData } from "@/lib/session"

/**
 * Oturumu başka bir şubeye taşır: yalnız `workshopId` ve `role` değişir.
 * Yeniden kimlik doğrulaması değildir — authenticatedAt/authMethod/surface damgası korunur
 * (yoksa yönetici oturum iptal kontrolü ve SSO yöntemi sıfırlanırdı, #1229, #1264).
 */
export async function moveSessionToWorkshop(
  workshopId: string,
  role: SessionData["role"],
): Promise<void> {
  const session = await getSession()
  session.workshopId = workshopId
  session.role = role
  await session.save()
}
