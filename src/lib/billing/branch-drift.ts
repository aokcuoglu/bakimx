// Saf (veritabanı bağımsız): scripts/workshop-admin.ts içe aktarabilsin diye.
import type { Workshop } from "@prisma/client"
import { pickAccountWorkshopId } from "./account-pick"
import { planBranchHeal, sameValue, type BranchInheritedField, type BranchInheritedPlan } from "./branch-lapse"
import { BRANCH_INHERITED_PLAN_FIELDS } from "./branch-plan-sync"

/**
 * Şube ayrışma sınıfı (#1126). Karar (#1128): kilitlemeyen ayrışma
 * eşitlenmez — şubenin kendi daha uzun ücretli dönemi kısaltılmaz.
 */
export type BranchDriftKind = "in_sync" | "locked_healable" | "locked_unhealable" | "account_locked" | "drift_not_locking"

type PlanRow = Pick<Workshop, "approvalStatus" | "liteFreeGrantedAt"> & BranchInheritedPlan

export function classifyBranchDrift(input: { branch: PlanRow; account: PlanRow }): {
  kind: BranchDriftKind
  changed: BranchInheritedField[]
} {
  const { branch, account } = input
  const decision = planBranchHeal({ isAccountWorkshop: false, branch, account })
  if (decision.heal) return { kind: "locked_healable", changed: decision.changed }
  const changed = BRANCH_INHERITED_PLAN_FIELDS.filter((f) => !sameValue(branch[f], account[f]))
  if (decision.reason === "account_locked" && changed.length > 0) return { kind: "account_locked", changed }
  if (decision.reason === "still_locked") return { kind: "locked_unhealable", changed }
  return { kind: changed.length > 0 ? "drift_not_locking" : "in_sync", changed }
}

export type DriftRow = PlanRow & { id: string; organizationId: string | null; createdAt: Date }

export type OrgDriftReport = {
  organizationId: string
  accountId: string
  branchCount: number
  branches: { id: string; kind: Exclude<BranchDriftKind, "in_sync">; changed: BranchInheritedField[] }[]
}

/** Kuruluş başına ayrışmış şubeleri bulur; kuruluşsuz satırlar yok sayılır. */
export function scanOrgBranchDrift(rows: readonly DriftRow[]): OrgDriftReport[] {
  const byOrg = new Map<string, DriftRow[]>()
  for (const row of rows) {
    if (!row.organizationId) continue
    const list = byOrg.get(row.organizationId)
    if (list) list.push(row)
    else byOrg.set(row.organizationId, [row])
  }
  const reports: OrgDriftReport[] = []
  for (const [organizationId, orgRows] of byOrg) {
    const accountId = pickAccountWorkshopId(orgRows)
    const account = orgRows.find((r) => r.id === accountId)
    if (!account) continue
    const branches: OrgDriftReport["branches"] = []
    for (const branch of orgRows) {
      if (branch.id === accountId) continue
      const { kind, changed } = classifyBranchDrift({ branch, account })
      if (kind !== "in_sync") branches.push({ id: branch.id, kind, changed })
    }
    reports.push({ organizationId, accountId, branchCount: orgRows.length - 1, branches })
  }
  return reports.sort((a, b) => a.organizationId.localeCompare(b.organizationId))
}

const KIND_LABEL: Record<Exclude<BranchDriftKind, "in_sync">, string> = {
  locked_healable: "kilitli, onarılabilir",
  locked_unhealable: "kilitli, onarılamaz",
  account_locked: "hesap da kilitli",
  drift_not_locking: "korunuyor (#1128)",
}

/** Yalnız kimlik + alan adı + sınıf; ad, e-posta ve değer yazmaz. */
export function formatDriftReport(reports: readonly OrgDriftReport[]): string[] {
  const lines: string[] = []
  let healable = 0
  let unhealable = 0
  let accountLocked = 0
  let notLocking = 0
  for (const report of reports) {
    if (report.branches.length === 0) continue
    lines.push(`kuruluş ${report.organizationId} (hesap ${report.accountId}, ${report.branchCount} şube)`)
    for (const b of report.branches) {
      if (b.kind === "locked_healable") healable++
      else if (b.kind === "locked_unhealable") unhealable++
      else if (b.kind === "account_locked") accountLocked++
      else notLocking++
      lines.push(`  şube ${b.id}: ${KIND_LABEL[b.kind]} [${b.changed.join(", ")}]`)
    }
  }
  lines.push(
    `Taranan kuruluş ${reports.length} · kilitli şube ${healable + unhealable} (onarılabilir ${healable}, onarılamayan ${unhealable}) · hesap da kilitli ${accountLocked} · kilitlemeyen kayma ${notLocking} (korunuyor)`,
  )
  return lines
}
