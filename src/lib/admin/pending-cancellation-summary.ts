import { Prisma } from "@prisma/client"
import {
  buildAdminAddonCancellationRows,
  type AdminAddonCancellationRow,
} from "../billing/admin-addon-cancellations"

/**
 * Bekleyen iptal hesaplarının TEK sorgusu (#1213): billing özeti, liste sayfası
 * ve CLI aynı `where`/`select`'i kullanır; sayı ile liste ayrışmaz. Liste yalnız
 * hesap atölyesinde yaşar.
 */
export const PENDING_CANCELLATION_ACCOUNT_QUERY = {
  where: { kind: "customer", addonCancellations: { not: Prisma.DbNull } },
  select: {
    id: true,
    name: true,
    addonCancellations: true,
    paidAddons: true,
    addons: true,
    extraBranchSlots: true,
    paidBranchSlots: true,
    currentPeriodEnd: true,
  },
} satisfies Prisma.WorkshopFindManyArgs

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

/** Bekleyen iptal listesinin süzgeci: tümü ya da yalnız vadesi geçmişler (#1213). */
export const PENDING_CANCELLATION_FILTERS = ["all", "due"] as const
export type PendingCancellationFilter = (typeof PENDING_CANCELLATION_FILTERS)[number]

/** Ham `?durum=` değerini sunucuda doğrular; tanınmayan değer "tümü"ne düşer. */
export function parsePendingCancellationFilter(value: string | string[] | undefined): PendingCancellationFilter {
  return PENDING_CANCELLATION_FILTERS.find((f) => f === value) ?? "all"
}

export type PendingCancellationListAccount = PendingCancellationAccount & { id: string; name: string }

export type PendingCancellationAccountRows = {
  id: string
  name: string
  currentPeriodEnd: Date | null
  /** Yalnız geçerli (`moot` olmayan) satırlar; süzgeç `due` ise yalnız vadesi geçmişler. */
  rows: AdminAddonCancellationRow[]
}

/**
 * Bekleyen dönem sonu iptali olan hesaplar (#1213) — özetle (`summarize…`) AYNI
 * sınıflandırma: anlamsız (`moot`) girdiler listelenmez. Sıra: önce vadesi
 * geçmişi olanlar, sonra en erken kapanış tarihi, sonra ad.
 */
export function listPendingAddonCancellations(
  accounts: readonly PendingCancellationListAccount[],
  now: Date,
  filter: PendingCancellationFilter = "all",
): PendingCancellationAccountRows[] {
  const out: PendingCancellationAccountRows[] = []
  for (const account of accounts) {
    const rows = buildAdminAddonCancellationRows({ ...account, now })
      .filter((r) => r.state !== "moot" && (filter === "all" || r.state === "due"))
      .sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime() || a.key.localeCompare(b.key))
    if (rows.length === 0) continue
    out.push({ id: account.id, name: account.name, currentPeriodEnd: account.currentPeriodEnd, rows })
  }
  const earliest = (a: PendingCancellationAccountRows) => a.rows[0].effectiveAt.getTime()
  const hasDue = (a: PendingCancellationAccountRows) => a.rows.some((r) => r.state === "due")
  return out.sort(
    (a, b) =>
      Number(hasDue(b)) - Number(hasDue(a)) || earliest(a) - earliest(b) || a.name.localeCompare(b.name, "tr"),
  )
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
