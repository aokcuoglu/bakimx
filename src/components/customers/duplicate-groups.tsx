"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Merge, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { EmptyState } from "@/components/shared/empty-state"
import { MergeConfirmDialog, MergePreviewSummary, useCustomerMergePreview } from "@/components/customers/merge-preview"
import type { DuplicateGroupView, DuplicateMemberView, DuplicateReason } from "@/lib/customers/duplicates"
import { formatPhoneTR } from "@/lib/format"
import { formatTrDate } from "@/lib/format-date"

const REASON_LABELS: Record<DuplicateReason, string> = {
  phone: "Aynı telefon",
  taxNumber: "Aynı vergi no",
  name: "Benzer ad",
}

/** Yalnız ad benzerliği zayıf bir bağdır; o kayıtlar varsayılan olarak seçilmez. */
function selectedByDefault(member: DuplicateMemberView): boolean {
  return member.matchedBy.includes("phone") || member.matchedBy.includes("taxNumber")
}

export function DuplicateGroups({ groups }: { groups: DuplicateGroupView[] }) {
  if (groups.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title="Olası mükerrer kayıt bulunamadı"
        description="Aynı telefon, vergi no ya da ada sahip müşteri kaydı yok."
      />
    )
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <DuplicateGroupCard key={group.key} group={group} />
      ))}
    </div>
  )
}

function DuplicateGroupCard({ group }: { group: DuplicateGroupView }) {
  const router = useRouter()
  const [primaryId, setPrimaryId] = useState(group.members[0].id)
  const [included, setIncluded] = useState<Set<string>>(
    () => new Set(group.members.filter(selectedByDefault).map((m) => m.id)),
  )
  const [confirming, setConfirming] = useState(false)

  const primary = group.members.find((m) => m.id === primaryId) ?? group.members[0]
  const duplicates = group.members.filter((m) => m.id !== primary.id && included.has(m.id))
  const duplicateIds = duplicates.map((m) => m.id)
  const preview = useCustomerMergePreview(confirming ? primary.id : null, duplicateIds)

  function toggle(id: string, checked: boolean) {
    setIncluded((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <span>{group.members.length} kayıt</span>
          {group.reasons.map((reason) => (
            <Badge key={reason} variant="secondary">
              {REASON_LABELS[reason]}
            </Badge>
          ))}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {group.members.map((member) => {
            const isPrimary = member.id === primary.id
            const checkboxId = `merge-${group.key}-${member.id}`
            return (
              <li key={member.id} className="flex items-start gap-3 rounded-md border border-border p-3">
                <Checkbox
                  id={checkboxId}
                  className="mt-0.5"
                  checked={isPrimary || included.has(member.id)}
                  disabled={isPrimary}
                  onCheckedChange={(checked) => toggle(member.id, checked === true)}
                  aria-label={`${member.label} birleştirmeye dahil`}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/customers/${member.id}`} className="font-medium text-primary hover:underline">
                      {member.label}
                    </Link>
                    {isPrimary ? <Badge variant="primary-tint">Ana kayıt</Badge> : null}
                  </div>
                  <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {member.phone ? <span>{formatPhoneTR(member.phone)}</span> : null}
                    {member.taxNumber ? <span>Vergi no: {member.taxNumber}</span> : null}
                    <span>{member.vehicles} araç</span>
                    <span>{member.intakes} araç kabul</span>
                    <span>Kayıt: {formatTrDate(member.createdAt)}</span>
                  </p>
                </div>
                {isPrimary ? null : (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPrimaryId(member.id)}>
                    Ana kayıt yap
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      </CardContent>
      <CardFooter className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Seçili kayıtlar “{primary.label}” kaydında birleşir; seçilmeyenler olduğu gibi kalır.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={duplicates.length === 0}
          onClick={() => setConfirming(true)}
        >
          <Merge className="size-4" />
          Seçilenleri birleştir
        </Button>
      </CardFooter>

      {duplicates.length > 0 ? (
        <MergeConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          survivorId={primary.id}
          survivorLabel={primary.label}
          duplicateIds={duplicateIds}
          duplicateLabels={duplicates.map((m) => m.label)}
          onMerged={() => router.refresh()}
        >
          <MergePreviewSummary state={preview} />
        </MergeConfirmDialog>
      ) : null}
    </Card>
  )
}
