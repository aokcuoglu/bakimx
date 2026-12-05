import { TeamDetailShell } from "@/components/settings/team-detail-shell"
import { TeamMembersPanel, type TeamMemberRow } from "@/components/settings/team-members-panel"
import type { UserRole } from "@prisma/client"
import { prisma } from "@/lib/db"
import { canActOnMember } from "@/lib/roles"
import { loadTeamPage } from "../load-team"

export const metadata = { title: "Ekip üyeleri" }

type MemberSource = {
  id: string
  firstName: string | null
  lastName: string | null
  email: string | null
  username: string | null
  role: UserRole
}

function row(member: MemberSource, actor: { id: string; role: UserRole }): TeamMemberRow {
  const name = `${member.firstName ?? ""} ${member.lastName ?? ""}`.trim()
  const identity = member.email ?? member.username ?? "—"
  return {
    id: member.id,
    name: name || identity,
    identity,
    manageable: member.id !== actor.id && canActOnMember(actor.role, member.role),
  }
}

export default async function TeamMembersPage({
  params,
}: {
  params: Promise<{ teamId: string }>
}) {
  const { teamId } = await params
  const loaded = await loadTeamPage(teamId, { members: true })
  if ("paywall" in loaded && loaded.paywall) return loaded.paywall
  if (!("team" in loaded) || !loaded.team || !loaded.user || loaded.canManage === undefined) {
    return <p className="py-12 text-center text-muted-foreground">İş yeri bilgisi bulunamadı</p>
  }
  const team = loaded.team
  const canManage = loaded.canManage
  const user = loaded.user
  const others = await prisma.user.findMany({
    // `NOT: { teamId }` SQL'de `teamId IS NULL` satırları da dışlar — ekipsiz üye aday olmazdı.
    where: {
      workshopId: user.workshopId,
      role: { not: "owner" },
      OR: [{ teamId: null }, { teamId: { not: team.id } }],
    },
    select: { id: true, firstName: true, lastName: true, email: true, username: true, role: true },
    orderBy: { createdAt: "asc" },
  })

  return (
    <TeamDetailShell team={team} active="members">
      <TeamMembersPanel
        teamId={team.id}
        canManage={canManage}
        members={team.members.map((member) => row(member, user))}
        candidates={others.map((member) => row(member, user)).filter((candidate) => candidate.manageable)}
      />
    </TeamDetailShell>
  )
}
