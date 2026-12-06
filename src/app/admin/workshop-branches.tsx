import Link from "next/link"
import { BranchStatusBadge } from "@/app/admin/branch-status-badge"
import { formatBranchCounts } from "@/lib/branches/branch-status"
import { splitBranchCounts } from "@/lib/branches/reopen-branch"
import { cn } from "@/lib/utils"
import { formatTrDate } from "@/lib/format-date"
import { workshopAdminHref } from "@/lib/sales/links"

export type WorkshopBranchRow = {
  id: string
  name: string
  city: string
  closedAt: Date | null
  isAccount: boolean
  isCurrent: boolean
}

/** Hesabın şubeleri: açık olanlar önce, kapalılar ayrışır (#1191). */
export function WorkshopBranches({ rows }: { rows: WorkshopBranchRow[] }) {
  const sorted = [...rows].sort(
    (a, b) => Number(a.closedAt != null) - Number(b.closedAt != null) || a.name.localeCompare(b.name, "tr"),
  )
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {formatBranchCounts(splitBranchCounts(rows))}
      </p>
      <ul className="divide-y rounded-md border">
        {sorted.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 p-3 text-sm">
            <Link
              href={workshopAdminHref(row.id)}
              className={cn("font-medium hover:underline", row.closedAt ? "text-muted-foreground" : "text-foreground")}
              aria-current={row.isCurrent ? "page" : undefined}
            >
              {row.name}
            </Link>
            <span className="text-muted-foreground">{row.city}</span>
            {row.isAccount && <BranchStatusBadge kind="account" />}
            {row.closedAt ? (
              <>
                <BranchStatusBadge kind="closed" />
                <span className="text-xs text-muted-foreground">Kapanış: {formatTrDate(row.closedAt)}</span>
              </>
            ) : (
              <BranchStatusBadge kind="open" />
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
