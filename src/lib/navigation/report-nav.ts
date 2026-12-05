import { Wrench, Users, Wallet, Boxes, HardHat, type LucideIcon } from "lucide-react"
import { actorCan, type Permission } from "@/lib/roles"
import type { PageHeaderActor } from "@/lib/navigation/page-headers"

export type ReportNavItem = {
  href: string
  label: string
  icon: LucideIcon
  permission?: Permission
}

export const REPORT_NAV: ReportNavItem[] = [
  { href: "/reports/orders", label: "Araç Kabulleri", icon: Wrench },
  { href: "/reports/customers", label: "Müşteriler", icon: Users },
  { href: "/reports/collections", label: "Tahsilatlar", icon: Wallet, permission: "cashbox.manage" },
  { href: "/reports/parts", label: "Parçalar", icon: Boxes },
  { href: "/reports/technicians", label: "Teknisyenler", icon: HardHat },
]

/**
 * İzni olmayan kullanıcının göremeyeceği rapor sekmelerini süzer. Kimlik yoksa
 * (`null`) izinli sekmeler gizlenir; sunucu kapısı asıl korumadır (#1492).
 */
export function filterReportNav(actor: PageHeaderActor | null): ReportNavItem[] {
  return REPORT_NAV.filter((item) => !item.permission || (actor != null && actorCan(actor, item.permission)))
}
