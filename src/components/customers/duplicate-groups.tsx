"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Merge, Users } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { EmptyState } from "@/components/shared/empty-state"
import { MergeConfirmDialog, MergePreviewSummary, useCustomerMergePreview } from "@/components/customers/merge-preview"
import {
  defaultPrimaryId,
  strongClusterIds,
  type DuplicateGroupView,
  type DuplicateReason,
} from "@/lib/customers/duplicates"
import { formatPhoneTR } from "@/lib/format"
import { formatTrDate } from "@/lib/format-date"

const REASON_LABELS: Record<DuplicateReason, string> = {
  phone: "Aynı telefon",
  taxNumber: "Aynı vergi no",
  name: "Benzer ad",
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
  const [primaryId, setPrimaryId] = useState(() => defaultPrimaryId(group.members))
  // Ön seçim ana kayda göre hesaplanır (yalnız telefon / vergi no zinciri, ad
  // bağı değil); kullanıcının işaretlemeleri bunun üstüne yazılır ve ana kayıt
  // değişince sıfırlanır.
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [confirming, setConfirming] = useState(false)

  const primary = group.members.find((m) => m.id === primaryId) ?? group.members[0]
  const preselected = strongClusterIds(group.members, primary.id)
  const isIncluded = (id: string) => overrides.get(id) ?? preselected.has(id)
  const duplicates = group.members.filter((m) => m.id !== primary.id && isIncluded(m.id))
  const duplicateIds = duplicates.map((m) => m.id)
  const preview = useCustomerMergePreview(confirming ? primary.id : null, duplicateIds)

  function toggle(id: string, checked: boolean) {
    setOverrides((prev) => new Map(prev).set(id, checked))
  }

  function makePrimary(id: string) {
    setPrimaryId(id)
    setOverrides(new Map())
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
              <li
                key={member.id}
                className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border border-border p-3"
              >
                <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
                  <Checkbox
                    id={checkboxId}
                    className="mt-3.5 sm:mt-0.5"
                    checked={isPrimary || isIncluded(member.id)}
                    disabled={isPrimary}
                    onCheckedChange={(checked) => toggle(member.id, checked === true)}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    {/* Ad, onay kutusunun etiketi: telefonda 44px dokunma alanı. */}
                    <Label htmlFor={checkboxId} className="min-h-11 cursor-pointer leading-5 sm:min-h-0">
                      {member.label}
                    </Label>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {isPrimary ? <Badge variant="primary-tint">Ana kayıt</Badge> : null}
                      {member.phone ? <span>{formatPhoneTR(member.phone)}</span> : null}
                      {member.taxNumber ? <span>Vergi no: {member.taxNumber}</span> : null}
                      <span>{member.vehicles} araç</span>
                      <span>{member.intakes} araç kabul</span>
                      <span>Kayıt: {formatTrDate(member.createdAt)}</span>
                      <Link href={`/customers/${member.id}`} className="text-primary hover:underline">
                        Kaydı aç
                      </Link>
                    </div>
                  </div>
                </div>
                {isPrimary ? null : (
                  <div className="grid w-full sm:w-auto">
                    <Button type="button" variant="outline" size="sm" onClick={() => makePrimary(member.id)}>
                      Ana kayıt yap
                    </Button>
                  </div>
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
          confirmDisabled={preview.status !== "ready"}
        >
          <MergePreviewSummary state={preview} />
        </MergeConfirmDialog>
      ) : null}
    </Card>
  )
}
