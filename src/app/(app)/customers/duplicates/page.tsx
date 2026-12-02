import { redirect } from "next/navigation"
import { getAppData } from "@/app/(app)/data"
import { AppShell } from "@/components/layout/app-shell"
import { DuplicateGroups } from "@/components/customers/duplicate-groups"
import { listDuplicateCandidates } from "@/lib/customers/duplicates"
import { prisma } from "@/lib/db"
import { actorCan } from "@/lib/roles"

export const metadata = { title: "Olası Mükerrer Müşteriler" }

export default async function CustomerDuplicatesPage() {
  const { user, workshop } = await getAppData()
  // Birleştirme `records.manage` ister; yetkisiz kullanıcı listeyi de görmez (#1237).
  if (!actorCan(user, "records.manage")) redirect("/customers")

  const groups = await listDuplicateCandidates(prisma, user.workshopId)

  return (
    <AppShell
      workshopName={workshop?.name}
      subtitle={groups.length > 0 ? `${groups.length} olası mükerrer grup` : undefined}
    >
      <DuplicateGroups groups={groups} />
    </AppShell>
  )
}
