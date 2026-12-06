import type { UserRole } from "@prisma/client"

/**
 * Kapalı şubeyi yeniden açma kuralları (#1191). Saf kod: veritabanına dokunmaz,
 * yazımı `reopen-branch-db.ts` yapar. Yeniden açma yalnız destek/admin işidir
 * (self-servis yok); şube hakkı yetmiyorsa açık hata verir, geçersiz kılma yoktur.
 */

export type BranchReopenReason = "not_found" | "is_account" | "not_closed" | "no_slot"

type SlotView = { used: number; limit: number; pendingCancel: number }

export const BRANCH_REOPEN_ERRORS = {
  not_found: "Şube bulunamadı.",
  is_account: "Ana şube kapatılamaz; yeniden açılacak bir şey yok.",
  not_closed: "Bu şube zaten açık.",
  no_slot: (slots: SlotView) =>
    `Şube hakkı yetersiz (${slots.used}/${slots.limit}). Önce hesabın ek şube hakkını artırın.` +
    (slots.pendingCancel > 0
      ? ` Dönem sonunda iptal edilecek ${slots.pendingCancel} şube hakkı yeni şube açmaya yetmez.`
      : ""),
} as const

export type BranchReopenEligibility = { ok: true } | { ok: false; reason: BranchReopenReason; error: string }

export type BranchReopenEligibilityInput = {
  branchId: string
  accountWorkshopId: string
  target: { kind: string; organizationId: string | null; closedAt: Date | null } | null
  /** Hesabın şube hakkı: `used` yalnız açık şubeleri sayar. */
  slots: { used: number; limit: number; pendingCancel: number; canCreate: boolean }
  organizationId: string | null
}

/** Sıra: hedef → ana şube → kapalı mı → hak. Hak en sonda: önce nedeni açık ret ver. */
export function evaluateBranchReopenEligibility(input: BranchReopenEligibilityInput): BranchReopenEligibility {
  const target = input.target
  if (!target || target.kind !== "customer") return refuse("not_found")
  if (!input.organizationId || target.organizationId !== input.organizationId) return refuse("not_found")
  if (input.branchId === input.accountWorkshopId) return refuse("is_account")
  if (target.closedAt == null) return refuse("not_closed")
  if (!input.slots.canCreate) {
    return { ok: false, reason: "no_slot", error: BRANCH_REOPEN_ERRORS.no_slot(input.slots) }
  }
  return { ok: true }
}

function refuse(reason: Exclude<BranchReopenReason, "no_slot">): BranchReopenEligibility {
  return { ok: false, reason, error: BRANCH_REOPEN_ERRORS[reason] }
}

export type BranchClosedRepointed = {
  userId: string
  /** Kapatmanın kullanıcıyı taşıdığı hedef atölye (kapanıştaki ev atölyesi DEĞİL). */
  workshopId: string
  clearedTeamId?: string
  clearedTechnicianId?: string
}

export type BranchClosedClearedLink = { userId: string; clearedTeamId?: string; clearedTechnicianId?: string }

export type BranchClosedAudit = {
  deactivatedMembershipIds: string[]
  deactivatedUserIds: string[]
  repointedUserIds: string[]
  repointedUsers: BranchClosedRepointed[]
  clearedLinks: BranchClosedClearedLink[]
}

function emptyClosedAudit(): BranchClosedAudit {
  return {
    deactivatedMembershipIds: [],
    deactivatedUserIds: [],
    repointedUserIds: [],
    repointedUsers: [],
    clearedLinks: [],
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []
}

function optionalId(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function objectList(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === "object")
    : []
}

function withClearedIds(entry: Record<string, unknown>) {
  const clearedTeamId = optionalId(entry.clearedTeamId)
  const clearedTechnicianId = optionalId(entry.clearedTechnicianId)
  return {
    ...(clearedTeamId ? { clearedTeamId } : {}),
    ...(clearedTechnicianId ? { clearedTechnicianId } : {}),
  }
}

/** Son `branch_closed` denetim kaydının `metadataJson`'ı; bozuk/boş girdi boş sonuç verir. */
export function parseBranchClosedAudit(json: string | null | undefined): BranchClosedAudit {
  if (!json) return emptyClosedAudit()
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return emptyClosedAudit()
  }
  if (!data || typeof data !== "object") return emptyClosedAudit()
  const record = data as Record<string, unknown>
  const seenRepointed = new Set<string>()
  const repointedUsers: BranchClosedRepointed[] = []
  for (const u of objectList(record.repointedUsers)) {
    if (typeof u.userId !== "string" || typeof u.workshopId !== "string") continue
    if (seenRepointed.has(u.userId)) continue
    seenRepointed.add(u.userId)
    repointedUsers.push({ userId: u.userId, workshopId: u.workshopId, ...withClearedIds(u) })
  }
  const seenCleared = new Set<string>()
  const clearedLinks: BranchClosedClearedLink[] = []
  for (const u of objectList(record.clearedLinks)) {
    if (typeof u.userId !== "string" || seenCleared.has(u.userId)) continue
    seenCleared.add(u.userId)
    clearedLinks.push({ userId: u.userId, ...withClearedIds(u) })
  }
  return {
    deactivatedMembershipIds: stringList(record.deactivatedMembershipIds),
    deactivatedUserIds: stringList(record.deactivatedUserIds),
    repointedUserIds: objectList(record.repointedUsers).flatMap((u) =>
      typeof u.userId === "string" ? [u.userId] : [],
    ),
    repointedUsers,
    clearedLinks,
  }
}

export type BranchReopenUserRow = {
  id: string
  workshopId: string
  isActive: boolean
  username: string | null
  teamId: string | null
  technicianId: string | null
}

export type BranchReopenRestoreInput = {
  branchId: string
  accountWorkshopIds: string[]
  audit: BranchClosedAudit
  users: BranchReopenUserRow[]
  /** Üyelik geri açıldıktan SONRAKİ aktif şube üyelikleri. */
  activeBranchMemberships: { userId: string; role: UserRole }[]
  branchTeamIds: string[]
  /** Şubeye ait personel kayıtları (bağlı olsun olmasın). */
  branchTechnicianIds: string[]
  /** Bunlardan hiçbir kullanıcıya bağlı olmayanlar. */
  linkableTechnicianIds: string[]
}

export type BranchReopenSkipKind = "home" | "team" | "technician"

export type BranchReopenRestorePlan = {
  homes: { userId: string; fromWorkshopId: string; role: UserRole }[]
  links: { userId: string; teamId?: string; technicianId?: string }[]
  skipped: { userId: string; kind: BranchReopenSkipKind; reason: string }[]
}

/** Tek tek bağ sayısı: ekip ve personel ayrı sayılır (kullanıcı sayısı değil). */
export function countRestoredLinks(links: readonly { teamId?: string; technicianId?: string }[]): number {
  return links.reduce((n, l) => n + (l.teamId ? 1 : 0) + (l.technicianId ? 1 : 0), 0)
}

/**
 * Yeniden açmada geri gelecek kayıtları seçer (#1511). Saf kod. Denetim kimlikleri yalnız
 * ADAYDIR: her biri mevcut satır durumuna karşı doğrulanır (hesap sınırı, şube sahipliği,
 * hâlâ boş/kapanış-anı değeri). Taşınan kullanıcının ana şubesi yalnız kapanışın yazdığı
 * yerde duruyorsa, aktifse, aktif şube üyeliği varsa ve başka yerde personel bağı yoksa döner.
 */
export function planBranchReopenRestores(input: BranchReopenRestoreInput): BranchReopenRestorePlan {
  const accountIds = new Set(input.accountWorkshopIds)
  const usersById = new Map(input.users.map((u) => [u.id, u]))
  const roleByUser = new Map(input.activeBranchMemberships.map((m) => [m.userId, m.role]))
  const teamIds = new Set(input.branchTeamIds)
  const branchTechnicians = new Set(input.branchTechnicianIds)
  const linkable = new Set(input.linkableTechnicianIds)
  const claimedTechnicians = new Set<string>()

  const plan: BranchReopenRestorePlan = { homes: [], links: [], skipped: [] }
  const skip = (userId: string, kind: BranchReopenSkipKind, reason: string) =>
    plan.skipped.push({ userId, kind, reason })
  const linkFor = (userId: string) => {
    let link = plan.links.find((l) => l.userId === userId)
    if (!link) {
      link = { userId }
      plan.links.push(link)
    }
    return link
  }

  type Candidate = {
    userId: string
    homeRestored: boolean
    homeWorkshopId: string
    clearedTeamId?: string
    clearedTechnicianId?: string
  }
  const candidates: Candidate[] = []

  for (const entry of input.audit.repointedUsers) {
    const user = usersById.get(entry.userId)
    const reason = !user
      ? "missing_user"
      : !accountIds.has(entry.workshopId) || entry.workshopId === input.branchId
        ? "foreign_workshop"
        : !accountIds.has(user.workshopId) && user.workshopId !== entry.workshopId
          ? "foreign_workshop"
          : !user.isActive
            ? "inactive"
            : user.username != null
              ? "username_user"
              : user.workshopId !== entry.workshopId
                ? "moved"
                : !roleByUser.has(entry.userId)
                  ? "no_branch_membership"
                  : user.technicianId != null
                    ? "linked_elsewhere"
                    : null
    if (reason || !user) {
      skip(entry.userId, "home", reason ?? "missing_user")
      // Ana şube dönmediyse ekip/personel de dönmez: anlamlı olduğu oturum yok.
      for (const kind of ["team", "technician"] as const) {
        const id = kind === "team" ? entry.clearedTeamId : entry.clearedTechnicianId
        if (id) skip(entry.userId, kind, "home_not_restored")
      }
      continue
    }
    plan.homes.push({ userId: entry.userId, fromWorkshopId: entry.workshopId, role: roleByUser.get(entry.userId) as UserRole })
    candidates.push({
      userId: entry.userId,
      homeRestored: true,
      homeWorkshopId: input.branchId,
      clearedTeamId: entry.clearedTeamId,
      clearedTechnicianId: entry.clearedTechnicianId,
    })
  }

  const repointedIds = new Set(input.audit.repointedUsers.map((e) => e.userId))
  for (const entry of input.audit.clearedLinks) {
    if (repointedIds.has(entry.userId)) continue
    const user = usersById.get(entry.userId)
    if (!user || !accountIds.has(user.workshopId)) {
      for (const kind of ["team", "technician"] as const) {
        const id = kind === "team" ? entry.clearedTeamId : entry.clearedTechnicianId
        if (id) skip(entry.userId, kind, user ? "foreign_workshop" : "missing_user")
      }
      continue
    }
    candidates.push({
      userId: entry.userId,
      homeRestored: false,
      homeWorkshopId: user.workshopId,
      clearedTeamId: entry.clearedTeamId,
      clearedTechnicianId: entry.clearedTechnicianId,
    })
  }

  for (const c of candidates) {
    const user = usersById.get(c.userId) as BranchReopenUserRow
    if (c.clearedTeamId) {
      if (user.teamId != null) skip(c.userId, "team", "occupied")
      else if (!teamIds.has(c.clearedTeamId)) skip(c.userId, "team", "not_in_branch")
      else linkFor(c.userId).teamId = c.clearedTeamId
    }
    if (c.clearedTechnicianId) {
      if (c.homeWorkshopId !== input.branchId) skip(c.userId, "technician", "home_elsewhere")
      else if (user.technicianId != null) skip(c.userId, "technician", "occupied")
      else if (!branchTechnicians.has(c.clearedTechnicianId)) skip(c.userId, "technician", "not_in_branch")
      else if (!linkable.has(c.clearedTechnicianId) || claimedTechnicians.has(c.clearedTechnicianId)) skip(c.userId, "technician", "taken")
      else {
        claimedTechnicians.add(c.clearedTechnicianId)
        linkFor(c.userId).technicianId = c.clearedTechnicianId
      }
    }
  }
  return plan
}

/** Açık ve kapalı şubeleri ayrı sayar (admin özeti, `scripts/workshop-admin.ts`). */
export function splitBranchCounts(rows: readonly { closedAt: Date | string | null }[]): {
  open: number
  closed: number
} {
  let closed = 0
  for (const row of rows) if (row.closedAt != null) closed += 1
  return { open: rows.length - closed, closed }
}
