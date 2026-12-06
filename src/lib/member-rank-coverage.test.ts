import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * Üye rütbe kapısı kapsamı (#1498). Mevcut bir üyeye işlem yapan her action
 * rütbeyi `canActOnMember` / `assertCanModifyMember` / `guardMember*Tx` ile
 * sınar; çıplak `ROLE_RANK[a] > ROLE_RANK[b]` eşit rütbeyi yanlış geçirir.
 * Kör nokta: kaynak taraması — çağrının doğru koşulda yapıldığını kanıtlamaz.
 */

const TEAM_ACTIONS = "src/app/(app)/settings/team/actions.ts"
const TEAMS_ACTIONS = "src/app/(app)/settings/members-and-teams/teams/actions.ts"
const NO_RAW_RANK = [
  TEAM_ACTIONS,
  TEAMS_ACTIONS,
  "src/lib/member-email-rules.ts",
  "src/lib/workshop-teams.ts",
  "src/components/settings/team-management.tsx",
  "src/components/settings/team-members-panel.tsx",
]
const RANK_CHECK = /canActOnMember\(|assertCanModifyMember\(|guardMember(?:Role|Active)ChangeTx\(|guardMemberEditTx\(|guardMemberEditAsActorTx\(|memberEmailScope\(|evaluate(?:Add|Change|Remove)MemberEmail\(|loadVerificationTarget\(|requestMemberEmail\(/

/** Mevcut üyeyi userId/userIds ile hedefleyen export'lar — rütbe kapısı zorunlu. */
const MEMBER_TARGETING: Array<{ file: string; fns: string[] }> = [
  {
    file: TEAM_ACTIONS,
    fns: [
      "updateMemberRoleAction",
      "setMemberActiveAction",
      "resetMemberPasswordAction",
      "setMemberTechnicianAction",
      "assignMemberTeamAction",
      "addMemberEmailAction",
      "changeMemberEmailAction",
      "removeMemberEmailAction",
      "resendMemberEmailVerificationAction",
      "cancelMemberEmailVerificationAction",
    ],
  },
  { file: TEAMS_ACTIONS, fns: ["addTeamMembersAction", "removeTeamMemberAction"] },
]

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8")

function exportBodies(src: string): Array<{ name: string; params: string; body: string }> {
  const re = /export async function (\w+)\(([^)]*)\)/g
  const starts: Array<{ name: string; params: string; index: number }> = []
  for (let m = re.exec(src); m; m = re.exec(src)) starts.push({ name: m[1], params: m[2], index: m.index })
  return starts.map((s, i) => ({
    name: s.name,
    params: s.params,
    body: src.slice(s.index, starts[i + 1]?.index ?? src.length),
  }))
}

describe("üye rütbe kapısı (#1498)", () => {
  for (const file of NO_RAW_RANK) {
    test(`${file} çıplak ROLE_RANK karşılaştırması içermez`, () => {
      expect(read(file)).not.toMatch(/ROLE_RANK\s*\[/)
    })
  }

  for (const { file, fns } of MEMBER_TARGETING) {
    const bodies = exportBodies(read(file))
    for (const fn of fns) {
      test(`${fn} rütbe kapısı çağırır`, () => {
        const found = bodies.find((b) => b.name === fn)
        expect(found).toBeDefined()
        expect(found!.body).toMatch(RANK_CHECK)
      })
    }
    test(`${file}: userId/userIds alan her export listede`, () => {
      const unlisted = bodies
        .filter((b) => /\buserIds?\b/.test(b.params) && !fns.includes(b.name))
        .map((b) => b.name)
      expect(unlisted).toEqual([])
    })
  }
})

describe("ekip aday listesi ekipsiz üyeleri içerir (#1498)", () => {
  const PAGE = "src/app/(app)/settings/members-and-teams/teams/[teamId]/members/page.tsx"
  const src = readFileSync(join(process.cwd(), PAGE), "utf8")

  test("teamId IS NULL üyeler dışlanmaz", () => {
    expect(src).not.toContain("NOT: { teamId: team.id }")
    expect(src).toContain("OR: [{ teamId: null }, { teamId: { not: team.id } }]")
  })
})
