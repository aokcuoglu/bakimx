import { isAdminEmail } from "@/lib/admin-membership"

/** Arama için en küçük okuma yüzeyi (testte sahtelenir). */
export type PlatformAdminAddressDb = {
  user: {
    findFirst(args: {
      where: { email: { equals: string; mode: "insensitive" }; platformAdmin: { isNot: null } }
      select: { id: true }
    }): Promise<{ id: string } | null>
  }
}

/**
 * Adres bir platform yöneticisine mi ait? `ADMIN_EMAILS` listesi ya da
 * `PlatformAdmin` satırı olan bir kullanıcının e-postası (harf duyarsız, #1474);
 * devre dışı yönetici de engeller. `User.email` global tekil olduğundan tablo
 * kolu çoğunlukla eskiden karışık harfle saklanmış adresleri yakalar.
 */
export async function isPlatformAdminAddress(db: PlatformAdminAddressDb, email: string): Promise<boolean> {
  if (isAdminEmail(email)) return true
  const row = await db.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, platformAdmin: { isNot: null } },
    select: { id: true },
  })
  return row !== null
}
