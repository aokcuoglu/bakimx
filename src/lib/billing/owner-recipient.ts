/**
 * Atölye sahibine giden sistem e-postalarının TEK alıcı kuralı (#1213): paket
 * yaşam döngüsü uyarıları (`lifecycle.ts`) ve admin ek özellik iptali
 * bildirimi (`addon-cancellation-notice.ts`) aynı sahibi seçer.
 *
 * Alıcı: e-postası olan ilk etkin sahip (en eski üyelik; eşitlikte kullanıcı
 * kaydı, sonra üyelik kimliği). `WorkshopMembership.role`, `User.role` ile
 * senkron tutulmaz (rol değişimi yalnız `User.role`'ü yazar); kullanıcının ev
 * atölyesi bu atölyeyse `User.role` yetkilidir (`src/lib/auth.ts`), bu yüzden
 * ev atölyesi burası olup artık sahip olmayanın bayat sahip üyeliği elenir.
 * Üyelikle sahip bulunamazsa ev atölyesi burası olan ilk etkin `User` sahibi;
 * o da yoksa atölyenin kendi e-postası; hiçbiri yoksa `email: null`.
 */

export type OwnerRecipientDb = {
  workshopMembership: {
    findMany(args: {
      where: {
        workshopId: string
        role: "owner"
        isActive: true
        user: { isActive: true; email: { not: null } }
        NOT: { user: { workshopId: string; role: { not: "owner" } } }
      }
      select: { user: { select: { email: true; firstName: true } } }
      orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }]
      take: number
    }): Promise<{ user: { email: string | null; firstName: string | null } }[]>
  }
  user: {
    findFirst(args: {
      where: { workshopId: string; role: "owner"; isActive: true; email: { not: null } }
      select: { email: true; firstName: true }
      orderBy: [{ createdAt: "asc" }, { id: "asc" }]
    }): Promise<{ email: string | null; firstName: string | null } | null>
  }
}

export type OwnerRecipient = { email: string | null; firstName: string }

export async function resolveOwnerRecipient(
  db: OwnerRecipientDb,
  workshopId: string,
  fallbackEmail: string | null,
): Promise<OwnerRecipient> {
  const [member] = await db.workshopMembership.findMany({
    where: {
      workshopId,
      role: "owner",
      isActive: true,
      user: { isActive: true, email: { not: null } },
      NOT: { user: { workshopId, role: { not: "owner" } } },
    },
    select: { user: { select: { email: true, firstName: true } } },
    orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }],
    take: 1,
  })
  const owner =
    member?.user ??
    (await db.user.findFirst({
      where: { workshopId, role: "owner", isActive: true, email: { not: null } },
      select: { email: true, firstName: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }))
  return { email: owner?.email || fallbackEmail || null, firstName: owner?.firstName || "" }
}
