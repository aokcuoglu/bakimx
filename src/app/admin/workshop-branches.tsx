import Link from "next/link"
import { Badge } from "@/components/ui/badge"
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
  const closed = sorted.filter((r) => r.closedAt != null).length
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {rows.length - closed} açık · {closed} kapalı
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
            {row.isAccount && <Badge variant="outline">Ana şube</Badge>}
            {row.closedAt ? (
              <>
                <Badge variant="secondary">Kapalı</Badge>
                <span className="text-xs text-muted-foreground">Kapanış: {formatTrDate(row.closedAt)}</span>
              </>
            ) : (
              <Badge variant="success-tint">Açık</Badge>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
