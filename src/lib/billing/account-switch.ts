import { isTechnicianRestrictedRole } from "@/lib/technician-route-access"

/** Şubeden ana şubeye geçince açılan sayfa (paket ve ek özellikler burada yönetilir). */
export const ACCOUNT_SWITCH_LANDING = "/settings/plans"

/**
 * Şube notundaki "Ana şubeye geç" düğmesi gösterilsin mi? /api/branches/switch'in
 * ucuz statik retlerini yansıtır; böylece 403 dönecek düğme çizilmez. Teknisyen
 * rolü kuralı rotadan bilinçli olarak daha sıkıdır (ürün kararı): rota geçişe izin
 * verir ama o rol /settings/plans'ı açamaz.
 */
export function canSwitchToAccountWorkshop(input: {
  isAccountWorkshop: boolean
  isImpersonating: boolean
  membership: { role: string; workshop: { kind: string; approvalStatus: string } } | null
}): boolean {
  const { isAccountWorkshop, isImpersonating, membership } = input
  if (isAccountWorkshop || isImpersonating || !membership) return false
  if (membership.workshop.kind !== "customer") return false
  if (membership.workshop.approvalStatus === "rejected") return false
  return !isTechnicianRestrictedRole(membership.role)
}
