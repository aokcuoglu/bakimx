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
  assertCanEditTeam,
  assertCanGrantRole,
  assertInviterCanStillGrant,
  resolveRoleDestination,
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
function fakeTx(teams: { id: string; workshopId: string; name: string; permissions?: string[] }[]) {
  const queries: { workshopId: string; name: string }[] = []
  const tx = {
    workshopTeam: {
      findFirst: async ({ where }: { where: { workshopId: string; name: string } }) => {
        queries.push(where)
        const found = teams.find((t) => t.workshopId === where.workshopId && t.name === where.name)
        return found ? { id: found.id, permissions: found.permissions ?? [] } : null
      },
    },
  }
  return { tx: tx as unknown as Parameters<typeof defaultTeamIdForRole>[0], queries }
}

const TEAMS = [
  { id: "t-mgr", workshopId: "w1", name: "Servis danışmanı", permissions: [...ROLE_PERMISSIONS.manager] },
  { id: "t-usta", workshopId: "w1", name: "Usta", permissions: [...ROLE_PERMISSIONS.usta] },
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
    expect(functionBody(teamActions, "updateMemberRoleAction")).toContain("resolveRoleDestination(")
    expect(functionBody(teamActions, "updateMemberRoleAction")).toContain("assertCanGrantTeam(")
    expect(functionBody(teamActions, "updateMemberRoleAction")).toContain("teamFrom")
    expect(functionBody(teamActions, "inviteMemberAction")).toContain("assertCanGrantRole(")
    expect(functionBody(teamActions, "createLocalMemberAction")).toContain("assertCanGrantRole(")
    expect(functionBody(teamActions, "setMemberTechnicianAction")).toContain("assertCanModifyMember(")
    expect(functionBody(teamActions, "createLocalMemberAction")).toContain("defaultTeamIdForRole(")
    expect(source("src/app/invite/[token]/actions.ts")).toContain("assertInviterCanStillGrant(")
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
      expect(body).toMatch(/canActOnMember\(|assertCanModifyMember\(/)
      expect(body).toMatch(/AuditLogAction\(|auditLog\.createMany\(/)
    }
  })
})

describe("hedef rolün izinleri aktörü aşamaz (#1489)", () => {
  const restrictedManager = {
    role: "manager" as const,
    teamPermissions: ROLE_PERMISSIONS.manager.filter((p) => p !== "cashbox.manage"),
  }

  test("rol değişiminde hedef ekip ve izinler çözülür", async () => {
    const { tx } = fakeTx(TEAMS)
    const dest = await resolveRoleDestination(tx, "w1", "manager")
    expect(dest.teamId).toBe("t-mgr")
    expect(dest.permissions).toContain("cashbox.manage")
  })

  test("ekip yoksa statik matris izinleri, owner için tam matris", async () => {
    const { tx } = fakeTx([])
    expect(await resolveRoleDestination(tx, "w1", "usta")).toEqual({
      teamId: null,
      permissions: ROLE_PERMISSIONS.usta,
    })
    expect((await resolveRoleDestination(tx, "w1", "owner")).teamId).toBeNull()
  })

  test("kısıtlı müdür bir üyeyi müdür rolüne yükseltemez", async () => {
    const { tx } = fakeTx(TEAMS)
    await expect(assertCanGrantRole(tx, restrictedManager, "w1", "manager")).rejects.toThrow(
      "Kendi yetkiniz dışında",
    )
  })

  test("ekip silinmişse statik matris sınanır", async () => {
    const { tx } = fakeTx([])
    await expect(assertCanGrantRole(tx, restrictedManager, "w1", "manager")).rejects.toThrow()
    expect(await assertCanGrantRole(tx, restrictedManager, "w1", "cirak")).toBeNull()
  })

  test("yeterli yetkili aktör ve sahip geçer, ekip id döner", async () => {
    const { tx } = fakeTx(TEAMS)
    expect(await assertCanGrantRole(tx, { role: "owner" }, "w1", "manager")).toBe("t-mgr")
    expect(await assertCanGrantRole(tx, { role: "manager" }, "w1", "usta")).toBe("t-usta")
  })
})

describe("assertCanEditTeam (#1489, #1507)", () => {
  const RANK_MSG = "Bu ekipte sizinle eşit ya da üst rütbeli üye var; ekibi düzenleyemezsiniz."
  const ustaWithTeamManage = {
    role: "usta" as const,
    teamPermissions: [...ROLE_PERMISSIONS.usta, "team.manage" as const],
  }
  test("ekibinde üstü rütbeli üye olan düzenleme reddedilir", () => {
    expect(() =>
      assertCanEditTeam(ustaWithTeamManage, ROLE_PERMISSIONS.usta, ["usta", "manager"]),
    ).toThrow(RANK_MSG)
  })
  test("mevcut izinleri aktörü aşan ekip düzenlenemez", () => {
    expect(() => assertCanEditTeam(ustaWithTeamManage, ROLE_PERMISSIONS.manager, ["cirak"])).toThrow(
      "Kendi yetkiniz dışında",
    )
  })
  test("eşit rütbeli üyesi olan ekip düzenlenemez (#1507)", () => {
    expect(() => assertCanEditTeam({ role: "manager" }, ROLE_PERMISSIONS.manager, ["manager"])).toThrow(RANK_MSG)
    expect(() => assertCanEditTeam(ustaWithTeamManage, ROLE_PERMISSIONS.usta, ["usta", "cirak"])).toThrow(RANK_MSG)
    expect(() => assertCanEditTeam(ustaWithTeamManage, ROLE_PERMISSIONS.usta, ["staff"])).toThrow(RANK_MSG)
  })
  test("yalnız alt rütbeli üyeli ekip düzenlenir; sahip her zaman geçer", () => {
    expect(() => assertCanEditTeam(ustaWithTeamManage, ROLE_PERMISSIONS.usta, ["cirak"])).not.toThrow()
    expect(() => assertCanEditTeam(ustaWithTeamManage, ROLE_PERMISSIONS.usta, [])).not.toThrow()
    expect(() => assertCanEditTeam({ role: "owner" }, ROLE_PERMISSIONS.manager, ["manager"])).not.toThrow()
    expect(() => assertCanEditTeam({ role: "owner" }, ROLE_PERMISSIONS.owner, ["owner"])).not.toThrow()
  })
  test("iki çağrı yeri aktörün kendi satırını dışlar; düzenleme kilit altında yazar (#1507)", () => {
    const teamsActions = source("src/app/(app)/settings/members-and-teams/teams/actions.ts")
    for (const name of ["saveWorkshopTeamAction", "deleteWorkshopTeamAction"]) {
      const body = functionBody(teamsActions, name)
      expect(body).toContain("members: { select: { id: true, role: true } }")
      expect(body).toContain(".filter((m) => m.id !== user.id).map((m) => m.role)")
    }
    const save = functionBody(teamsActions, "saveWorkshopTeamAction")
    const lock = save.indexOf("lockWorkshopTx(tx")
    expect(lock).toBeGreaterThan(-1)
    expect(lock).toBeLessThan(save.indexOf("tx.workshopTeam.findFirst("))
    expect(save.indexOf("tx.workshopTeam.findFirst(")).toBeLessThan(save.indexOf("assertCanEditTeam("))
    expect(save.indexOf("assertCanEditTeam(")).toBeLessThan(save.indexOf("tx.workshopTeam.update("))
    expect(save).not.toContain("prisma.workshopTeam.update(")
    // "Üyeleri var" sayımı süzülmemiş listeyle yapılır (aktör de üyedir).
    expect(functionBody(teamsActions, "deleteWorkshopTeamAction")).toContain("team.members.length > 0")
  })
})

describe("assertCanModifyMember (#1489)", () => {
  test("üstü rütbeye dokunulamaz (teknisyen bağlama dahil)", async () => {
    const { assertCanModifyMember } = await import("@/lib/rbac")
    expect(() => assertCanModifyMember("manager", "owner")).toThrow("Bu kullanıcıyı düzenleme yetkiniz yok.")
    expect(() => assertCanModifyMember("manager", "usta")).not.toThrow()
  })
  test("eşit rütbeye dokunulamaz, yalnız yönetici eşitine dokunur (#1498)", async () => {
    const { assertCanModifyMember } = await import("@/lib/rbac")
    expect(() => assertCanModifyMember("manager", "manager")).toThrow("Bu kullanıcıyı düzenleme yetkiniz yok.")
    expect(() => assertCanModifyMember("usta", "staff")).toThrow("Bu kullanıcıyı düzenleme yetkiniz yok.")
    expect(() => assertCanModifyMember("owner", "owner")).not.toThrow()
  })
  test("üç tek-alan action'ı kilit altında rütbeyi yeniden sınar (#1498)", () => {
    const teamActions = source("src/app/(app)/settings/team/actions.ts")
    const teamsActions = source("src/app/(app)/settings/members-and-teams/teams/actions.ts")
    for (const [src, name] of [
      [teamActions, "resetMemberPasswordAction"],
      [teamActions, "setMemberTechnicianAction"],
      [teamActions, "assignMemberTeamAction"],
      [teamsActions, "removeTeamMemberAction"],
    ] as const) {
      const body = functionBody(src, name)
      expect(body.indexOf("guardMemberEditAsActorTx(tx")).toBeGreaterThan(-1)
      expect(body.indexOf("guardMemberEditAsActorTx(tx")).toBeLessThan(body.indexOf("writeMemberTx(tx"))
    }
  })
})

describe("davet kabulünde davet edenin yetkisi yeniden sınanır (#1489)", () => {
  const restrictedPerms = ROLE_PERMISSIONS.manager.filter((p) => p !== "cashbox.manage")
  const restrictedTeam = (name: string) => ({ id: "t-mgr", workshopId: "w1", name, permissions: restrictedPerms })

  function inviteTx(
    teams: { id: string; workshopId: string; name: string; permissions?: string[] }[],
    inviter: {
      role: string
      isActive?: boolean
      workshopId?: string
      teamPermissions?: string[]
      teamWorkshopId?: string
    } | null,
    membership: { role: string; isActive: boolean } | null = null,
  ) {
    const base = fakeTx(teams).tx as unknown as Record<string, unknown>
    return {
      ...base,
      user: {
        findFirst: async ({ where }: { where: { id: string; isActive: boolean } }) => {
          if (!inviter || where.id !== "u-own" && where.id !== "u-mgr" && where.id !== "u-x") return null
          if (!(inviter.isActive ?? true) || where.isActive !== true) return null
          return {
            role: inviter.role,
            workshopId: inviter.workshopId ?? "w1",
            team: inviter.teamPermissions
              ? { workshopId: inviter.teamWorkshopId ?? "w1", permissions: inviter.teamPermissions }
              : null,
          }
        },
      },
      workshopMembership: {
        findFirst: async ({ where }: { where: { userId: string; workshopId: string; isActive: boolean } }) =>
          membership && where.userId.startsWith("u-") && where.workshopId === "w1" && membership.isActive === where.isActive
            ? { role: membership.role }
            : null,
      },
    } as unknown as Parameters<typeof assertInviterCanStillGrant>[0]
  }

  test("kısıtlı müdür: varsayılan ekip yeniden adlandırılınca kabul reddedilir", async () => {
    const tx = inviteTx([restrictedTeam("Başka ad")], { role: "manager", teamPermissions: restrictedPerms })
    await expect(assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).rejects.toThrow(
      "Bu davet artık geçerli değil.",
    )
  })

  test("kısıtlı müdür: varsayılan ekip silinince kabul reddedilir", async () => {
    const tx = inviteTx([], { role: "manager", teamPermissions: restrictedPerms })
    await expect(assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).rejects.toThrow(
      "Bu davet artık geçerli değil.",
    )
  })

  test("kısıtlı müdür: ekip yerinde kalırsa kabul edilir", async () => {
    const tx = inviteTx([restrictedTeam("Servis danışmanı")], { role: "manager", teamPermissions: restrictedPerms })
    expect(await assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).toBe("t-mgr")
  })

  test("sahip davet eden her durumda geçer", async () => {
    const tx = inviteTx([], { role: "owner" })
    expect(await assertInviterCanStillGrant(tx, "w1", "u-own", "manager")).toBeNull()
  })

  test("kısıtsız müdür, varsayılan ekip yerindeyken geçer", async () => {
    const tx = inviteTx(TEAMS, { role: "manager", teamPermissions: [...ROLE_PERMISSIONS.manager] })
    expect(await assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).toBe("t-mgr")
  })

  test("davet eden yok, pasif, başka atölyede ya da kayıtsızsa reddedilir", async () => {
    for (const inviter of [null, { role: "owner", isActive: false }, { role: "owner", workshopId: "w2" }]) {
      await expect(
        assertInviterCanStillGrant(inviteTx(TEAMS, inviter), "w1", "u-x", "usta"),
      ).rejects.toThrow("Bu davet artık geçerli değil.")
    }
    await expect(
      assertInviterCanStillGrant(inviteTx(TEAMS, { role: "owner" }), "w1", null, "usta"),
    ).rejects.toThrow("Bu davet artık geçerli değil.")
  })

  test("yansıma başka şubede ama etkin üyelik varsa sahip davet geçer", async () => {
    const tx = inviteTx(TEAMS, { role: "usta", workshopId: "w2" }, { role: "owner", isActive: true })
    expect(await assertInviterCanStillGrant(tx, "w1", "u-own", "manager")).toBe("t-mgr")
  })

  test("başka şubede üyelik rolü ekipsiz statik matrisle sınanır", async () => {
    const tx = inviteTx(TEAMS, { role: "owner", workshopId: "w2" }, { role: "usta", isActive: true })
    await expect(assertInviterCanStillGrant(tx, "w1", "u-x", "manager")).rejects.toThrow(
      "Bu davet artık geçerli değil.",
    )
  })

  test("yansıma başka şubede, ekip bu atölyenin ve kısıtlıysa ekip izinleri sınanır", async () => {
    const tx = inviteTx(
      [restrictedTeam("Başka ad")],
      { role: "manager", workshopId: "w2", teamPermissions: restrictedPerms },
      { role: "manager", isActive: true },
    )
    await expect(assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).rejects.toThrow(
      "Bu davet artık geçerli değil.",
    )
  })

  test("başka atölyenin kısıtlı ekibi şubede yalnız kısıtlar: müdür daveti reddedilir (#1499)", async () => {
    const tx = inviteTx(
      TEAMS,
      { role: "owner", workshopId: "w2", teamWorkshopId: "w2", teamPermissions: restrictedPerms },
      { role: "manager", isActive: true },
    )
    await expect(assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).rejects.toThrow(
      "Bu davet artık geçerli değil.",
    )
  })

  test("yansıma bu atölyede ama ekip başka atölyenin ve kısıtlıysa müdür daveti reddedilir (#1499)", async () => {
    const tx = inviteTx(TEAMS, {
      role: "manager",
      workshopId: "w1",
      teamWorkshopId: "w2",
      teamPermissions: restrictedPerms,
    })
    await expect(assertInviterCanStillGrant(tx, "w1", "u-mgr", "manager")).rejects.toThrow(
      "Bu davet artık geçerli değil.",
    )
  })

  test("etkin üyelik yoksa (pasif ya da hiç) reddedilir", async () => {
    for (const membership of [{ role: "owner", isActive: false }, null]) {
      const tx = inviteTx(TEAMS, { role: "owner", workshopId: "w2" }, membership)
      await expect(assertInviterCanStillGrant(tx, "w1", "u-own", "usta")).rejects.toThrow(
        "Bu davet artık geçerli değil.",
      )
    }
  })

  test("kabul eylemi kapıyı işlem içinde, atölye kilidinden sonra çağırır", () => {
    const accept = source("src/app/invite/[token]/actions.ts")
    expect(accept).toContain("assertInviterCanStillGrant(tx,")
    expect(accept.indexOf("FOR UPDATE")).toBeLessThan(accept.indexOf("assertInviterCanStillGrant(tx,"))
    expect(accept.indexOf("assertInviterCanStillGrant(tx,")).toBeLessThan(accept.indexOf("tx.user.create("))
  })
})

describe("davet yeniden gönderme, ekip silme, rol yarışı kablolaması (#1489)", () => {
  const teamActions = source("src/app/(app)/settings/team/actions.ts")
  const teamsActions = source("src/app/(app)/settings/members-and-teams/teams/actions.ts")
  test("resendInviteAction hedef rolün izinlerini sınar ve davetçiyi yeniden damgalar", () => {
    const body = functionBody(teamActions, "resendInviteAction")
    expect(body).toContain("assertCanGrantRole(")
    expect(body).toContain("createdByUserId: user.id")
  })
  test("resendInviteAction daveti kilit altında yeniden okur ve koşullu yazar (#1520)", () => {
    const body = functionBody(teamActions, "resendInviteAction")
    const lock = body.indexOf("lockWorkshopTx(tx")
    const actor = body.indexOf("assertCanManageTeam(actor)")
    const reread = body.indexOf("tx.invite.findFirst(")
    const status = body.indexOf('fresh.status !== "pending"')
    const write = body.indexOf("tx.invite.updateMany(")
    const reject = body.indexOf("if (!reissued) return fail(")
    const audit = body.indexOf("AuditLogAction(")
    const mail = body.indexOf("sendInviteEmail(")
    for (const i of [lock, actor, reread, status, write, reject, audit, mail]) expect(i).toBeGreaterThan(-1)
    expect(lock).toBeLessThan(actor)
    expect(actor).toBeLessThan(reread)
    expect(reread).toBeLessThan(status)
    expect(status).toBeLessThan(write)
    expect(body).not.toContain("tx.invite.update(")
    expect(write).toBeLessThan(reject)
    expect(reject).toBeLessThan(audit)
    expect(audit).toBeLessThan(mail)
  })
  test("revokeInviteAction denetim kaydını yalnız başarılı geri almadan sonra yazar (#1517)", () => {
    const body = functionBody(teamActions, "revokeInviteAction")
    expect(body).toContain("invite_revoked")
    const tx = body.indexOf("$transaction(")
    const reject = body.indexOf("if (!revoked) return fail(")
    const audit = body.indexOf("AuditLogAction(")
    for (const i of [tx, reject, audit]) expect(i).toBeGreaterThan(-1)
    expect(tx).toBeLessThan(reject)
    expect(reject).toBeLessThan(audit)
  })
  test("deleteWorkshopTeamAction düzenleme kapısı ve denetim kaydı taşır", () => {
    const body = functionBody(teamsActions, "deleteWorkshopTeamAction")
    expect(body).toContain("assertCanEditTeam(")
    expect(body).toContain('"team_deleted"')
    expect(body).toContain("$transaction(")
    expect(body.indexOf("FOR UPDATE")).toBeLessThan(body.indexOf("tx.workshopTeam.delete("))
  })
  test("ekip atama yolları teamId yazmadan önce Workshop kilidini alır", () => {
    const add = functionBody(teamsActions, "addTeamMembersAction")
    expect(add.indexOf("lockWorkshopTx(tx")).toBeGreaterThan(-1)
    expect(add.indexOf("lockWorkshopTx(tx")).toBeLessThan(add.indexOf("tx.user.updateMany("))
    const assign = functionBody(teamActions, "assignMemberTeamAction")
    expect(assign.indexOf("guardMemberEditAsActorTx(tx")).toBeGreaterThan(-1)
    expect(assign.indexOf("guardMemberEditAsActorTx(tx")).toBeLessThan(assign.indexOf("writeMemberTx(tx"))
  })
  test("addTeamMembersAction kilit sonrası satırları yeniden okuyup rütbeyi yeniden sınar (#1498)", () => {
    const add = functionBody(teamsActions, "addTeamMembersAction")
    const lock = add.indexOf("lockWorkshopTx(tx")
    const write = add.indexOf("tx.user.updateMany(")
    const reread = add.indexOf("tx.user.findMany(", lock)
    const recheck = add.indexOf("canActOnMember(", lock)
    expect(lock).toBeGreaterThan(-1)
    expect(reread).toBeGreaterThan(lock)
    expect(reread).toBeLessThan(write)
    expect(recheck).toBeGreaterThan(lock)
    expect(recheck).toBeLessThan(write)
    expect(add.slice(write)).toContain("id: { in: fresh.map(")
  })
  test("updateMemberRoleAction rol/ekibi kilit sonrası taze satırdan okur", () => {
    const body = functionBody(teamActions, "updateMemberRoleAction")
    // Kilit + taze okuma ortak kapıda (#1491); karar o taze satırdan kurulur.
    expect(body).toContain("guardMemberRoleChangeAsActorTx(tx")
    expect(body.indexOf("guardMemberRoleChangeAsActorTx(tx")).toBeLessThan(body.indexOf("resolveRoleDestination("))
    expect(body).toContain("from = { role: fresh.role, teamId: fresh.teamId }")
    expect(body).toContain("from.role !== newRole")
    expect(body).toContain("teamFrom: from.teamId")
  })
})
