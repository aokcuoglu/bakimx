/**
 * Şube yeniden açma bildiriminin alıcısı (#1466). Diyaloğun "aktif sahip yok"
 * uyarısı, erişim geri verme ve e-posta AYNI sahip tanımını kullanır:
 * `activeAccountOwnerWhere` (sahip üyelik + aktif üyelik + aktif kullanıcı) ve
 * e-postası olan ilk sahip. `resolveOwnerRecipient`'ın ev-atölyesi `User` düşüşü
 * burada YOKTUR: üyeliği pasif sahibe "sahibine gönderildi" denmesin diye. Sahip
 * bulunamazsa atölyenin kendi e-postası (`kind: "workshop"`) ya da alıcı yok.
 * Betikten içe aktarılır: yalnız göreli içe aktarım; sunucuya özel paket ve e-posta yok.
 */
import { activeAccountOwnerWhere } from "./reopen-branch-tx"

export type BranchReopenRecipient =
  | { email: string; kind: "owner" | "workshop" }
  | { email: null; kind: null }

export type BranchReopenRecipientDb = {
  workshopMembership: {
    findMany(args: {
      where: {
        workshopId: string
        role: "owner"
        isActive: boolean
        user: { isActive: boolean; email: { not: null } }
      }
      select: { user: { select: { email: true } } }
      orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }]
      take: number
    }): Promise<{ user: { email: string | null } }[]>
  }
}

export async function resolveBranchReopenRecipient(
  db: BranchReopenRecipientDb,
  accountWorkshopId: string,
  workshopEmail: string | null,
): Promise<BranchReopenRecipient> {
  const base = activeAccountOwnerWhere(accountWorkshopId)
  const [member] = await db.workshopMembership.findMany({
    where: { ...base, user: { ...base.user, email: { not: null } } },
    select: { user: { select: { email: true } } },
    orderBy: [{ createdAt: "asc" }, { user: { createdAt: "asc" } }, { id: "asc" }],
    take: 1,
  })
  if (member?.user.email) return { email: member.user.email, kind: "owner" }
  if (workshopEmail) return { email: workshopEmail, kind: "workshop" }
  return { email: null, kind: null }
}
