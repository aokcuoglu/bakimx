import { redirect } from "next/navigation"
import type { UserRole } from "@prisma/client"
import { actorCan } from "@/lib/roles"

type CashboxViewer = { role: UserRole; teamPermissions?: readonly string[] | null }

/**
 * Kasa sayfalarının okuma kapısı: `cashbox.manage` izni olmayan kullanıcı
 * günlük ciroyu, tahsilatları ve alacakları göremez (#1488). Sayfalarda
 * paywall → `getAppData()` → bu çağrı sırasıyla, ilk veri sorgusundan önce
 * çalışır. Yazma kapısı değildir; salt-okunur atölye izinli kullanıcısı okur.
 */
export function requireCashboxView(user: CashboxViewer): void {
  if (!actorCan(user, "cashbox.manage")) redirect("/dashboard")
}
