import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { actorCan, parsePermissions } from "@/lib/roles"
import { ROLE_PERMISSIONS } from "@/lib/roles"
import { assertCanManageTeam } from "@/lib/rbac"
import type { AuthUser } from "@/lib/auth"
import {
  assertCanGrantTeam,
  canSeedDefaultTeams,
  defaultTeamIdForRole,
  defaultTeamNameForRole,
} from "@/lib/workshop-teams"

const source = (path: string) => readFileSync(join(import.meta.dir, "../..", path), "utf8")

/** `export async function <name>(…) { … }` gövdesi — bir sonraki `export`a kadar. */
function functionBody(file: string, name: string): string {
  const start = file.indexOf(`export async function ${name}(`)
  if (start === -1) throw new Error(`${name} bulunamadı`)
  const next = file.indexOf("\nexport ", start + 1)
  return file.slice(start, next === -1 ? undefined : next)
}

describe("ekip izinleri", () => {
  test("sahip ekip listesinden bağımsız tam yetkilidir", () => {
    expect(actorCan({ role: "owner", teamPermissions: [] }, "billing.manage")).toBe(true)
  })

  test("ekip atanmış üyede kutu listesi geçerlidir", () => {
    expect(
      actorCan({ role: "cirak", teamPermissions: ["order.edit"] }, "order.edit"),
    ).toBe(true)
    expect(
      actorCan({ role: "usta", teamPermissions: ["order.edit"] }, "parts.purchase"),
    ).toBe(false)
  })

  test("ekip yoksa statik rol matrisi durur", () => {
    expect(actorCan({ role: "cirak", teamPermissions: null }, "parts.purchase")).toBe(true)
    expect(actorCan({ role: "cirak", teamPermissions: null }, "order.edit")).toBe(false)
  })

  test("bilinmeyen anahtarlar yok sayılır", () => {
    expect(parsePermissions(["order.edit", "nope"])).toEqual(["order.edit"])
  })
})

describe("varsayılan ekip oluşturma yazma yolu (#736)", () => {
  test("listWorkshopTeams salt okunurdur", () => {
    const body = functionBody(source("src/lib/workshop-teams.ts"), "listWorkshopTeams")
    expect(body).not.toMatch(/ensureWorkshopTeams|createMany|updateMany|\.create\(|\.update\(|\.upsert\(/)
  })

  test("yalnız ekip yönetebilen ve salt-okunur taklitte olmayan aktör oluşturabilir", () => {
    expect(canSeedDefaultTeams({ role: "owner" })).toBe(true)
    expect(canSeedDefaultTeams({ role: "manager" })).toBe(true)
    expect(canSeedDefaultTeams({ role: "owner", impersonationReadOnly: true })).toBe(false)
    expect(canSeedDefaultTeams({ role: "usta" })).toBe(false)
    expect(canSeedDefaultTeams({ role: "cirak" })).toBe(false)
    // Ekip izni statik rolün önüne geçer: team.manage verilmemiş yönetici oluşturamaz.
    expect(canSeedDefaultTeams({ role: "manager", teamPermissions: ["order.edit"] })).toBe(false)
    expect(canSeedDefaultTeams({ role: "usta", teamPermissions: ["team.manage"] })).toBe(true)
  })

  test("ayar sayfaları yetki kapılı yükleyiciyi kullanır, ham ensure çağırmaz", () => {
    for (const page of [
      "src/app/(app)/settings/members-and-teams/members/page.tsx",
      "src/app/(app)/settings/members-and-teams/teams/page.tsx",
    ]) {
      const file = source(page)
      expect(file).toContain("loadWorkshopTeamsForSettings(user)")
      expect(file).not.toContain("ensureWorkshopTeams")
    }
  })

  test("üyeler sayfası ekipleri üye listesinden ÖNCE hazırlar", () => {
    const file = source("src/app/(app)/settings/members-and-teams/members/page.tsx")
    const teamsAt = file.indexOf("await loadWorkshopTeamsForSettings(user)")
    const membersAt = file.indexOf("prisma.user.findMany")
    expect(teamsAt).toBeGreaterThan(-1)
    expect(membersAt).toBeGreaterThan(teamsAt)
    // Ekip yükleyicisi üyelerle aynı Promise.all içinde koşmamalı.
    const parallel = file.slice(file.indexOf("Promise.all([", teamsAt))
    expect(parallel.slice(0, parallel.indexOf("])"))).not.toContain("loadWorkshopTeamsForSettings")
  })
})


/** `workshopTeam.findFirst` sahtesi: atölye + ada göre çözer, sorguyu kaydeder. */
function fakeTx(teams: { id: string; workshopId: string; name: string }[]) {
  const queries: { workshopId: string; name: string }[] = []
  const tx = {
    workshopTeam: {
      findFirst: async ({ where }: { where: { workshopId: string; name: string } }) => {
        queries.push(where)
        return teams.find((t) => t.workshopId === where.workshopId && t.name === where.name) ?? null
      },
    },
  }
  return { tx: tx as unknown as Parameters<typeof defaultTeamIdForRole>[0], queries }
}

const TEAMS = [
  { id: "t-mgr", workshopId: "w1", name: "Servis danışmanı" },
  { id: "t-usta", workshopId: "w1", name: "Usta" },
  { id: "t-cirak", workshopId: "w1", name: "Çırak" },
  { id: "t-other", workshopId: "w2", name: "Usta" },
]

describe("rol değişiminde ekip taşıma (#1489)", () => {
  test("rol → varsayılan ekip adı eşlemesi", () => {
    expect(defaultTeamNameForRole("manager")).toBe("Servis danışmanı")
    expect(defaultTeamNameForRole("usta")).toBe("Usta")
    expect(defaultTeamNameForRole("staff")).toBe("Usta")
    expect(defaultTeamNameForRole("cirak")).toBe("Çırak")
    expect(defaultTeamNameForRole("owner")).toBeNull()
  })

  test("yalnız kendi atölyesinin varsayılan ekibini çözer", async () => {
    const { tx, queries } = fakeTx(TEAMS)
    expect(await defaultTeamIdForRole(tx, "w1", "usta")).toBe("t-usta")
    expect(queries[0]?.workshopId).toBe("w1")
    expect(await defaultTeamIdForRole(tx, "w2", "usta")).toBe("t-other")
  })

  test("owner ekipsiz; ekip yoksa null", async () => {
    const { tx, queries } = fakeTx(TEAMS)
    expect(await defaultTeamIdForRole(tx, "w1", "owner")).toBeNull()
    expect(queries).toHaveLength(0)
    expect(await defaultTeamIdForRole(tx, "w3", "cirak")).toBeNull()
  })

  test("müdürden çırağa düşen üye kasa yetkisini kaybeder", async () => {
    const { tx } = fakeTx(TEAMS)
    const oldTeam = [...ROLE_PERMISSIONS.manager]
    expect(actorCan({ role: "cirak", teamPermissions: oldTeam }, "cashbox.manage")).toBe(true) // kayma: bugünkü hata
    const teamId = await defaultTeamIdForRole(tx, "w1", "cirak")
    expect(teamId).toBe("t-cirak")
    const after = { role: "cirak" as const, teamPermissions: [...ROLE_PERMISSIONS.cirak] }
    expect(actorCan(after, "cashbox.manage")).toBe(false)
  })

  test("ustadan müdüre yükselen üye müdür yetkisi kazanır", async () => {
    const { tx } = fakeTx(TEAMS)
    expect(await defaultTeamIdForRole(tx, "w1", "manager")).toBe("t-mgr")
    const after = { role: "manager" as const, teamPermissions: [...ROLE_PERMISSIONS.manager] }
    expect(actorCan({ role: "manager", teamPermissions: [...ROLE_PERMISSIONS.usta] }, "cashbox.manage")).toBe(false)
    expect(actorCan(after, "cashbox.manage")).toBe(true)
  })
})

describe("assertCanGrantTeam (#1489)", () => {
  test("aktörün taşımadığı izin içeren ekip reddedilir", () => {
    const actor = { role: "manager" as const, teamPermissions: ["team.manage", "order.edit"] }
    expect(() => assertCanGrantTeam(actor, ["order.edit"])).not.toThrow()
    expect(() => assertCanGrantTeam(actor, ["order.edit", "cashbox.manage"])).toThrow(
      "Kendi yetkiniz dışında bir yetki veremezsiniz.",
    )
  })

  test("sahip her zaman geçer; ekipsiz aktör statik matrisle sınanır", () => {
    expect(() => assertCanGrantTeam({ role: "owner" }, ROLE_PERMISSIONS.owner)).not.toThrow()
    expect(() => assertCanGrantTeam({ role: "usta" }, ["cashbox.manage"])).toThrow()
  })

  test("çıkarma: hedefin statik rol matrisi aktörü aşarsa reddedilir", () => {
    const actor = { role: "manager" as const, teamPermissions: ["team.manage"] }
    expect(() => assertCanGrantTeam(actor, ROLE_PERMISSIONS.usta)).toThrow()
  })
})

describe("assertCanManageTeam ekip izni okur (#1489)", () => {
  const as = (u: object) => u as AuthUser
  test("ekibine team.manage verilmiş usta geçer", () => {
    expect(() => assertCanManageTeam(as({ role: "usta", teamPermissions: ["team.manage"] }))).not.toThrow()
  })
  test("ekibinden team.manage alınmış müdür reddedilir", () => {
    expect(() => assertCanManageTeam(as({ role: "manager", teamPermissions: ["order.edit"] }))).toThrow()
  })
})

describe("ekip bağlama kablolaması (#1489)", () => {
  const teamActions = source("src/app/(app)/settings/team/actions.ts")
  const teamsActions = source("src/app/(app)/settings/members-and-teams/teams/actions.ts")
  test("rol değişimi, yerel üye, davet ve konsol defaultTeamIdForRole çağırır", () => {
    expect(functionBody(teamActions, "updateMemberRoleAction")).toContain("defaultTeamIdForRole(")
    expect(functionBody(teamActions, "createLocalMemberAction")).toContain("defaultTeamIdForRole(")
    expect(source("src/app/invite/[token]/actions.ts")).toContain("defaultTeamIdForRole(")
    expect(source("src/app/admin/actions.ts")).toContain("defaultTeamIdForRole(")
  })
  test("ekip atama yolları assertCanGrantTeam çağırır", () => {
    expect(functionBody(teamActions, "assignMemberTeamAction")).toContain("assertCanGrantTeam(")
    expect(functionBody(teamsActions, "addTeamMembersAction")).toContain("assertCanGrantTeam(")
    expect(functionBody(teamsActions, "removeTeamMemberAction")).toContain("assertCanGrantTeam(")
    expect(functionBody(teamsActions, "saveWorkshopTeamAction")).toContain("assertCanGrantTeam(")
  })
  test("toplu ekleme ve çıkarma rütbe kontrolü ve AuditLog taşır", () => {
    for (const name of ["addTeamMembersAction", "removeTeamMemberAction"]) {
      const body = functionBody(teamsActions, name)
      expect(body).toContain("ROLE_RANK")
      expect(body).toContain("AuditLogAction(")
    }
  })
})
