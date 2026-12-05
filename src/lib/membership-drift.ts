import { UserRole, type Prisma } from "@prisma/client"

/**
 * #1443: ev atölyesi üyeliği (`membership.workshopId = user.workshopId`) ile
 * `User.role` / `User.isActive` arasındaki kayma. Prisma iki tablonun
 * sütunlarını `where`de kıyaslayamaz; satırlar kimlik + değerlerle okunur,
 * kayma burada saf işlevle seçilir. Başka atölyelerin (şube) üyelikleri
 * kasıtlı olarak seçilmez: orada `User` değerleri esas değildir.
 */
export const MEMBERSHIP_DRIFT_QUERY = {
  // Kapatılmış şubenin üyelikleri kapatma sırasında bilerek pasiflenir
  // (close-branch-db); `--apply` onları asla yeniden açmamalı.
  where: { workshop: { closedAt: null } },
  select: {
    id: true,
    userId: true,
    workshopId: true,
    role: true,
    isActive: true,
    user: { select: { workshopId: true, role: true, isActive: true } },
  },
  orderBy: { id: "asc" },
} as const satisfies Prisma.WorkshopMembershipFindManyArgs

export type MembershipDriftRow = {
  id: string
  userId: string
  workshopId: string
  role: UserRole
  isActive: boolean
  user: { workshopId: string; role: UserRole; isActive: boolean }
}

export type MembershipDrift = {
  id: string
  userId: string
  workshopId: string
  from: { role: UserRole; isActive: boolean }
  to: { role: UserRole; isActive: boolean }
}

export function selectMembershipDrift(rows: readonly MembershipDriftRow[]): MembershipDrift[] {
  return rows
    .filter((r) => r.workshopId === r.user.workshopId && (r.role !== r.user.role || r.isActive !== r.user.isActive))
    .map((r) => ({
      id: r.id,
      userId: r.userId,
      workshopId: r.workshopId,
      from: { role: r.role, isActive: r.isActive },
      to: { role: r.user.role, isActive: r.user.isActive },
    }))
}

/** `--audit`: denetim kaydındaki son rol değişiklikleri (salt-okunur). */
export const ROLE_AUDIT_ACTIONS = ["member_role_changed", "workshop_user_role_updated"] as const

export type RoleAuditEntry = {
  workshopId: string
  entityId: string
  action: string
  metadataJson: string | null
  createdAt: Date
}

export type MembershipAuditRow = { id: string; userId: string; workshopId: string; role: UserRole }

export type AuditMismatch = {
  membershipId: string
  userId: string
  workshopId: string
  auditRole: UserRole
  membershipRole: UserRole
  auditAt: Date
}

const ROLES = new Set<string>(Object.values(UserRole))

/** Metadata biçimleri: ekip `{from,to}`, admin `{before,after}`; hedef rol = to/after. */
export function auditTargetRole(e: Pick<RoleAuditEntry, "metadataJson">): UserRole | null {
  if (!e.metadataJson) return null
  try {
    const m = JSON.parse(e.metadataJson) as { to?: unknown; after?: unknown }
    const v = typeof m.to === "string" ? m.to : typeof m.after === "string" ? m.after : null
    return v && ROLES.has(v) ? (v as UserRole) : null
  } catch {
    return null
  }
}

/** Her (kullanıcı, atölye) için EN YENİ rol değişikliği ile üyelik rolünü kıyaslar. */
export function selectAuditMismatches(
  memberships: readonly MembershipAuditRow[],
  entries: readonly RoleAuditEntry[]
): AuditMismatch[] {
  const newest = new Map<string, { role: UserRole; at: Date }>()
  for (const e of entries) {
    if (!(ROLE_AUDIT_ACTIONS as readonly string[]).includes(e.action)) continue
    const role = auditTargetRole(e)
    if (!role) continue
    const key = `${e.entityId}:${e.workshopId}`
    const prev = newest.get(key)
    if (!prev || e.createdAt > prev.at) newest.set(key, { role, at: e.createdAt })
  }
  const out: AuditMismatch[] = []
  for (const m of memberships) {
    const n = newest.get(`${m.userId}:${m.workshopId}`)
    if (n && n.role !== m.role) {
      out.push({ membershipId: m.id, userId: m.userId, workshopId: m.workshopId, auditRole: n.role, membershipRole: m.role, auditAt: n.at })
    }
  }
  return out
}
