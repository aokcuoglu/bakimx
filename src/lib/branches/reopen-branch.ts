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

export type BranchClosedAudit = {
  deactivatedMembershipIds: string[]
  deactivatedUserIds: string[]
  repointedUserIds: string[]
}

const EMPTY_CLOSED_AUDIT: BranchClosedAudit = {
  deactivatedMembershipIds: [],
  deactivatedUserIds: [],
  repointedUserIds: [],
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []
}

/** Son `branch_closed` denetim kaydının `metadataJson`'ı; bozuk/boş girdi boş sonuç verir. */
export function parseBranchClosedAudit(json: string | null | undefined): BranchClosedAudit {
  if (!json) return { ...EMPTY_CLOSED_AUDIT }
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return { ...EMPTY_CLOSED_AUDIT }
  }
  if (!data || typeof data !== "object") return { ...EMPTY_CLOSED_AUDIT }
  const record = data as Record<string, unknown>
  const repointed = Array.isArray(record.repointedUsers)
    ? record.repointedUsers.flatMap((u) =>
        u && typeof u === "object" && typeof (u as { userId?: unknown }).userId === "string"
          ? [(u as { userId: string }).userId]
          : [],
      )
    : []
  return {
    deactivatedMembershipIds: stringList(record.deactivatedMembershipIds),
    deactivatedUserIds: stringList(record.deactivatedUserIds),
    repointedUserIds: repointed,
  }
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
