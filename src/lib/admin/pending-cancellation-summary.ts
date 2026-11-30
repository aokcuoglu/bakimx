import {
  buildAdminAddonCancellationRows,
  type AdminAddonCancellationRow,
} from "../billing/admin-addon-cancellations"

export type PendingCancellationAccount = {
  addonCancellations: unknown
  paidAddons: readonly string[]
  addons: readonly string[]
  extraBranchSlots: number
  paidBranchSlots: number
  currentPeriodEnd: Date | null
}

export type PendingCancellationSummary = {
  /** Geçerli (planlı + vadesi geçmiş) girdi sayısı; anlamsız (`moot`) girdiler sayılmaz. */
  entries: number
  /** En az bir geçerli girdisi olan hesap sayısı. */
  accounts: number
  /** Vadesi geçmiş ama uygulanmamış girdi sayısı. */
  due: number
}

/**
 * Admin faturalama özeti için bekleyen dönem sonu iptalleri (#1194). Durum,
 * atölye detayındaki listeyle AYNI sınıflandırmadan (`buildAdminAddonCancellationRows`)
 * okunur; yeniden türetilmez.
 */
export function summarizePendingAddonCancellations(
  accounts: readonly PendingCancellationAccount[],
  now: Date,
): PendingCancellationSummary {
  let entries = 0
  let withEntries = 0
  let due = 0
  for (const account of accounts) {
    const live: AdminAddonCancellationRow[] = buildAdminAddonCancellationRows({ ...account, now }).filter(
      (r) => r.state !== "moot",
    )
    if (live.length === 0) continue
    withEntries += 1
    entries += live.length
    due += live.filter((r) => r.state === "due").length
  }
  return { entries, accounts: withEntries, due }
}
