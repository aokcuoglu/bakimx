import Link from "next/link"
import { BellOff } from "lucide-react"
import { getAdminContext } from "@/lib/admin"
import { getPendingCancellationAccounts } from "@/app/admin/data"
import {
  parsePendingCancellationFilter,
  type PendingCancellationFilter,
} from "@/lib/admin/pending-cancellation-summary"
import type { AdminAddonCancellationRow, AdminAddonCancellationState } from "@/lib/billing/admin-addon-cancellations"
import { formatTrDate } from "@/lib/format-date"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/shared/empty-state"

export const metadata = { title: "Bekleyen İptaller · Yönetim" }

export const dynamic = "force-dynamic"

const STATE_BADGES: Record<AdminAddonCancellationState, { label: string; variant: "warning-tint" | "primary-tint" | "secondary" }> = {
  scheduled: { label: "Dönem sonunda kapanacak", variant: "warning-tint" },
  due: { label: "Vadesi geçti · uygulanmayı bekliyor", variant: "primary-tint" },
  moot: { label: "Geçersiz · temizlenebilir", variant: "secondary" },
}

const FILTER_LABELS: Record<PendingCancellationFilter, string> = {
  all: "Tümü",
  due: "Vadesi geçmiş",
}

function rowSubject(row: AdminAddonCancellationRow): string {
  return row.key === "multiBranch" ? `${row.name} · ${row.effectiveQuantity} hak` : row.name
}

export default async function AdminPendingCancellationsPage({
  searchParams,
}: {
  // `searchParams` bir Promise'tir ve `await` edilmelidir (AGENTS.md, PR #336).
  searchParams: Promise<{ durum?: string | string[] }>
}) {
  // Faturalama sayfasıyla aynı kapı: her yönetici bağlamı görebilir; kaldırma
  // iş yeri detayında `manageWorkshops` ile korunur.
  await getAdminContext()
  const filter = parsePendingCancellationFilter((await searchParams).durum)
  const accounts = await getPendingCancellationAccounts(filter)
  const entryCount = accounts.reduce((sum, a) => sum + a.rows.length, 0)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-page-title text-foreground">Bekleyen İptaller</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Dönem sonunda kapanacak ek özellikler. İptali kaldırmak için iş yerine gidin.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(FILTER_LABELS) as PendingCancellationFilter[]).map((key) => (
          <Button key={key} asChild variant={filter === key ? "foreground" : "outline"}>
            <Link
              href={key === "all" ? "/admin/billing/cancellations" : `/admin/billing/cancellations?durum=${key}`}
              aria-current={filter === key ? "page" : undefined}
            >
              {FILTER_LABELS[key]}
            </Link>
          </Button>
        ))}
        <Button asChild variant="ghost">
          <Link href="/admin/billing">Faturalandırmaya dön</Link>
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        {accounts.length} hesap · {entryCount} iptal
      </p>

      {accounts.length === 0 ? (
        <EmptyState
          icon={BellOff}
          title={filter === "due" ? "Vadesi geçmiş iptal yok" : "Bekleyen iptal yok"}
          description={
            filter === "due"
              ? "Tüm bekleyen iptaller henüz vadesine ulaşmadı."
              : "Dönem sonunda kapanacak ek özellik bulunan hesap yok."
          }
          action={filter === "due" ? { label: "Tüm bekleyen iptaller", href: "/admin/billing/cancellations" } : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {accounts.map((account) => (
            <li key={account.id} className="min-w-0 rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  href={`/admin/workshops/${account.id}`}
                  className="min-w-0 break-words text-sm font-semibold text-primary hover:underline"
                >
                  {account.name}
                </Link>
                {account.currentPeriodEnd && (
                  <span className="text-xs text-muted-foreground">Dönem sonu: {formatTrDate(account.currentPeriodEnd)}</span>
                )}
              </div>
              <ul className="mt-3 divide-y rounded-md border">
                {account.rows.map((row) => {
                  const badge = STATE_BADGES[row.state]
                  return (
                    <li key={row.key} className="flex flex-col gap-1 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-foreground">{rowSubject(row)}</p>
                        <p className="text-xs text-muted-foreground">Kapanış: {formatTrDate(row.effectiveAt)}</p>
                      </div>
                      <Badge variant={badge.variant} className="self-start sm:self-center">
                        {badge.label}
                      </Badge>
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
