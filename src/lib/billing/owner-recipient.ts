/**
 * Atölye sahibine giden sistem e-postalarının TEK alıcı kuralı (#1213): paket
 * yaşam döngüsü uyarıları (`lifecycle.ts`) ve admin ek özellik iptali
 * bildirimi (`addon-cancellation-notice.ts`) aynı sahibi seçer.
 *
 * Alıcı: e-postası olan ilk etkin sahip (en eski üyelik; eşitlikte kullanıcı
 * kaydı, sonra üyelik kimliği); yoksa atölyenin kendi e-postası; ikisi de yoksa
 * `email: null`.
 */

export type OwnerRecipientDb = {
  workshopMembership: {
    findMany(args: {
      where: { workshopId: string; role: "owner"; isActive: true; user: { isActive: true; email: { not: null } } }
      select: { user: { select: { email: true; firstName: true } } }
      orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }]
      take: number
    }): Promise<{ user: { email: string | null; firstName: string | null } }[]>
  }
}

export type OwnerRecipient = { email: string | null; firstName: string }

export async function resolveOwnerRecipient(
  db: OwnerRecipientDb,
  workshopId: string,
  fallbackEmail: string | null,
): Promise<OwnerRecipient> {
  const [owner] = await db.workshopMembership.findMany({
    where: { workshopId, role: "owner", isActive: true, user: { isActive: true, email: { not: null } } },
    select: { user: { select: { email: true, firstName: true } } },
    orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }],
    take: 1,
  })
  return { email: owner?.user.email || fallbackEmail || null, firstName: owner?.user.firstName || "" }
}
