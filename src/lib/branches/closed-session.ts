import type { UserRole } from "@prisma/client"

/**
 * Kapalı şubede kalmış oturumun kurtarma kararı (#1210). Saf mantık: veritabanı
 * yok; layout karar için gereken olguları toplar, burası ne yapılacağını söyler.
 *
 * - etkin şube kapalı + 0 açık üyelik → çıkış (anlaşılır mesajla girişe)
 * - etkin şube kapalı + 1 açık üyelik → o şubeye otomatik geçiş
 * - etkin şube kapalı + 2+ açık üyelik → şube seçimi
 * - etkin şube açık ama çerez kapalı bir şubeyi gösteriyor → etkin şubeyle çerezi eşitle
 * - aksi hâlde dokunma
 */
export type OpenMembership = { workshopId: string; role: UserRole }

export type ClosedSessionRecovery =
  | { kind: "none" }
  | { kind: "auto"; workshopId: string; role: UserRole }
  | { kind: "pick" }
  | { kind: "logout" }

export function planClosedSessionRecovery(input: {
  effectiveWorkshopId: string
  effectiveRole: UserRole
  effectiveClosed: boolean
  staleSessionClosed: boolean
  openMemberships: OpenMembership[]
}): ClosedSessionRecovery {
  if (!input.effectiveClosed) {
    return input.staleSessionClosed
      ? { kind: "auto", workshopId: input.effectiveWorkshopId, role: input.effectiveRole }
      : { kind: "none" }
  }
  if (input.openMemberships.length === 0) return { kind: "logout" }
  if (input.openMemberships.length === 1) {
    const [only] = input.openMemberships
    return { kind: "auto", workshopId: only.workshopId, role: only.role }
  }
  return { kind: "pick" }
}
