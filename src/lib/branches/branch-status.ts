// Yalnız göreli içe aktarım: scripts/workshop-admin.ts de bu etiketleri kullanır.

/** Şube durum etiketlerinin tek kaynağı (#1216): admin sayfaları, liste ve CLI buradan okur. */
export const BRANCH_STATUS_LABELS = { open: "Açık", closed: "Kapalı", account: "Ana şube" } as const

export type BranchStatus = "open" | "closed"

export function branchStatusOf(row: { closedAt: Date | string | null }): BranchStatus {
  return row.closedAt == null ? "open" : "closed"
}

/** `/admin/workshops` "Şube durumu" süzgeci seçenekleri. */
export const BRANCH_STATUS_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Tümü" },
  { value: "open", label: BRANCH_STATUS_LABELS.open },
  { value: "closed", label: BRANCH_STATUS_LABELS.closed },
]

/** "3 açık · 1 kapalı" */
export function formatBranchCounts(counts: { open: number; closed: number }): string {
  const open = BRANCH_STATUS_LABELS.open.toLocaleLowerCase("tr-TR")
  const closed = BRANCH_STATUS_LABELS.closed.toLocaleLowerCase("tr-TR")
  return `${counts.open} ${open} · ${counts.closed} ${closed}`
}

/** CLI liste satırı etiketi: "[KAPALI 2026-12-01]" */
export function closedBranchTag(dayKey: string): string {
  return `[${BRANCH_STATUS_LABELS.closed.toLocaleUpperCase("tr-TR")} ${dayKey}]`
}
