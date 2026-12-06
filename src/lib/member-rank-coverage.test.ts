import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * Üye rütbe kapısı kapsamı (#1498). Mevcut bir üyeye işlem yapan her action
 * rütbeyi `canActOnMember` / `assertCanModifyMember` / `guardMember*Tx` ile
 * sınar; çıplak `ROLE_RANK[a] > ROLE_RANK[b]` eşit rütbeyi yanlış geçirir.
 * Kör nokta: kaynak taraması — çağrının doğru koşulda yapıldığını kanıtlamaz.
 *
 * #1510: aktörün rolü VE ekip izinleri Workshop kilidi altında yeniden okunur.
 * Kör nokta (ikinci blok): kaynak taraması — rol başka adlı bir değişkene kopyalanıp
 * geçirilirse görünmez; işlem sonrası kod da taranır (yanlış pozitif olabilir).
 * #1517: `revokeInviteAction` da kilit altında aktörü yeniden okur.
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
const RANK_CHECK = /canActOnMember\(|assertCanModifyMember\(|guardMember(?:Role|Active)ChangeAsActorTx\(|guardMemberEditAsActorTx\(|memberEmailScope\(|evaluate(?:Add|Change|Remove)MemberEmail\(|loadVerificationTarget\(|requestMemberEmail\(/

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

describe("aktör rolü ve izinleri kilit altında okunur (#1510)", () => {
  /** Kilit altında aktörü yeniden okuması gereken export'lar. */
  const LOCKED_ACTOR: Array<{ file: string; fns: string[] }> = [
    {
      file: TEAM_ACTIONS,
      fns: [
        "updateMemberRoleAction",
        "setMemberActiveAction",
        "resetMemberPasswordAction",
        "setMemberTechnicianAction",
        "assignMemberTeamAction",
        "createLocalMemberAction",
        "inviteMemberAction",
        "resendInviteAction",
        "revokeInviteAction",
      ],
    },
    {
      file: TEAMS_ACTIONS,
      fns: ["saveWorkshopTeamAction", "deleteWorkshopTeamAction", "addTeamMembersAction", "removeTeamMemberAction"],
    },
  ]
  const CONSOLE_ONLY_GUARD = /guardMember(?:Role|Active)ChangeTx\(|guardMemberEditTx\(/
  const SESSION_ROLE_TO_GUARD = /actorRole\s*[:=]\s*\w+\.role\b/
  const SESSION_ACTOR_IN_TX =
    /user\.role|assertCanManageTeam\(\s*user\s*\)|assertCan(?:GrantTeam|EditTeam|GrantRole)\(\s*(?:\w+\s*,\s*)?user\s*,|canActOnMember\(user\.role/

  for (const { file, fns } of LOCKED_ACTOR) {
    const src = read(file)
    test(`${file}: konsol yolu kapıları ve oturum rolü kapıya geçirilmez`, () => {
      expect(src).not.toMatch(CONSOLE_ONLY_GUARD)
      expect(src).not.toMatch(SESSION_ROLE_TO_GUARD)
    })

    const bodies = exportBodies(src)
    for (const fn of fns) {
      test(`${fn} aktörü kilit altında okur ve işlem içinde oturum rolünü/iznini kullanmaz`, () => {
        const found = bodies.find((b) => b.name === fn)
        expect(found).toBeDefined()
        const body = found!.body
        expect(body).toMatch(/readActorTx\(tx|AsActorTx\(tx/)
        const readAt = body.indexOf("readActorTx(tx")
        if (readAt !== -1) {
          const lock = [body.indexOf("lockWorkshopTx(tx"), body.indexOf("FOR UPDATE")].filter((i) => i !== -1)
          expect(lock.length).toBeGreaterThan(0)
          expect(Math.min(...lock)).toBeLessThan(readAt)
        }
        const tx = body.slice(body.indexOf("$transaction("))
        expect(tx).not.toMatch(SESSION_ACTOR_IN_TX)
      })
    }
  }

  test("üyeyi hedefleyen her action kilitli aktör kapısından geçer ya da listede (#1510)", () => {
    const listed = LOCKED_ACTOR.find((l) => l.file === TEAM_ACTIONS)!.fns
    // `exportBodies` sonraki dışa aktarılmayan yardımcıları da içerir; yalnız işlevin kendi gövdesi (ilk satır başı `}`e kadar).
    const ownBody = (body: string) => body.slice(0, body.indexOf("\n}\n") + 3)
    const LOCKED_PATH = /AsActorTx\(tx|readActorTx\(tx|memberEmailScope\(|requestMemberEmail\(|loadVerificationTarget\(/
    const bodies = exportBodies(read(TEAM_ACTIONS))
    const fns = MEMBER_TARGETING.find((m) => m.file === TEAM_ACTIONS)!.fns
    const offenders = fns.filter((fn) => !listed.includes(fn) && !LOCKED_PATH.test(ownBody(bodies.find((b) => b.name === fn)?.body ?? "")))
    expect(offenders).toEqual([])
  })

  test("`inviteId` alan her export kilitli aktör listesinde (#1517)", () => {
    const listed = LOCKED_ACTOR.find((l) => l.file === TEAM_ACTIONS)!.fns
    const unlisted = exportBodies(read(TEAM_ACTIONS))
      .filter((b) => /\binviteId\b/.test(b.params))
      .map((b) => b.name)
      .filter((name) => !listed.includes(name))
    expect(unlisted).toEqual([])
  })

  test("ekip dosyasındaki her export listede (yeni action listeyi atlayamaz)", () => {
    const listed = LOCKED_ACTOR.find((l) => l.file === TEAMS_ACTIONS)!.fns
    const unlisted = exportBodies(read(TEAMS_ACTIONS))
      .map((b) => b.name)
      .filter((name) => !listed.includes(name))
    expect(unlisted).toEqual([])
  })

  test("hiçbir kapı çağıran tarafından verilen rolü almaz", () => {
    expect(read("src/lib/member-mutations.ts")).not.toMatch(/args:\s*\{[^}]*actorRole/)
  })

  test("konsol (admin) aktör okumaz", () => {
    const admin = read("src/app/admin/actions.ts")
    expect(admin).not.toContain("AsActorTx(")
    expect(admin).not.toContain("readActorTx(")
  })
})
