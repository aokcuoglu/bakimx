import { redirect } from "next/navigation"

export const metadata = { title: "Üyeler ve ekipler" }

export default function MembersAndTeamsRedirect() {
  redirect("/settings/members-and-teams/members")
}
