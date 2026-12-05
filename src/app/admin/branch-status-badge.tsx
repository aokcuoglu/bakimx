import { Badge } from "@/components/ui/badge"
import { BRANCH_STATUS_LABELS } from "@/lib/branches/branch-status"

const VARIANT = { open: "success-tint", closed: "secondary", account: "outline" } as const

/** Şube durum rozeti; metin tek etiket haritasından gelir (#1216). */
export function BranchStatusBadge({
  kind,
  className,
}: {
  kind: keyof typeof BRANCH_STATUS_LABELS
  className?: string
}) {
  return (
    <Badge variant={VARIANT[kind]} className={className}>
      {BRANCH_STATUS_LABELS[kind]}
    </Badge>
  )
}
