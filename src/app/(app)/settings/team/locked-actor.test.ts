import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { dbResponses, installGateMocks, sessionPatch, writes } from "@/lib/testing/gate-action-mocks"
import { installTransparentMock } from "@/lib/testing/transparent-mock"
import { MEMBER_EDIT_FORBIDDEN } from "@/lib/roles"

/**
 * #1510 — üye ve ekip action'ları aktörün rolünü VE ekip izinlerini Workshop
 * kilidi altında yeniden okur. Oturum (`requireWritableFeatureWorkshop`) hâlâ
 * "müdür" görür ve kilit öncesi hızlı yol geçer; yalnız kilit altındaki okuma
 * rütbesi/izni düşmüş aktörü reddeder. Her red için hiçbir yazma işlemi olmaz.
 * #1517 — `revokeInviteAction` da aynı kalıba girer (kilit altında aktör + davet okuması).
 */

await installGateMocks(mock, { beforeEach, afterAll })

// İstek kapsamı dışında `headers()`/`revalidatePath` fırlatır; denetim kaydı ve e-posta gözlenir.
const sideEffects: { audit: string[]; mail: string[] } = { audit: [], mail: [] }
beforeEach(() => {
  sideEffects.audit = []
  sideEffects.mail = []
})
await installTransparentMock(mock, "next/headers", { headers: async () => new Headers({ host: "localhost:3001" }) }, { beforeEach, afterAll })
// `next/cache` ve `@/lib/audit` başka test dosyalarında ham sahtelendiği için burada şeffaf kurulamaz
// (test-mock-isolation); ham sahte gerçek dışa aktarımları korur ve yalnız bu dosyada gözlem yapar.
const realCache = await import("next/cache")
const realAudit = await import("@/lib/audit")
mock.module("next/cache", () => ({ ...realCache, revalidatePath: () => undefined }))
mock.module("@/lib/audit", () => ({
  ...realAudit,
  AuditLogAction: async (...args: unknown[]) => void sideEffects.audit.push(String(args[4])),
}))
await installTransparentMock(
  mock,
  "@/lib/communications",
  { sendEmailDirect: async (...args: unknown[]) => void sideEffects.mail.push(String(args[0])) },
  { beforeEach, afterAll }
)

const team = await import("@/app/(app)/settings/team/actions")
const teams = await import("@/app/(app)/settings/members-and-teams/teams/actions")

const NOT_ALLOWED = "Bu işlem için yetkiniz yok."
const CANNOT_ASSIGN = "Kendinizden yüksek bir rol atayamazsınız."
const TEAM_RANK = "Bu ekipte sizinle eşit ya da üst rütbeli üye var; ekibi düzenleyemezsiniz."
const CANNOT_GRANT = "Kendi yetkiniz dışında bir yetki veremezsiniz."
const INVITE_GONE = "Bu davet artık geçerli değil."
const WRITE = /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)$/

const inviteRow = {
  id: "i1",
  workshopId: "ws-1",
  role: "usta",
  status: "pending",
  expiresAt: new Date(Date.now() + 86_400_000),
}

type Actor = { role: string; team?: { workshopId: string; permissions: string[] } | null }

const memberRow = {
  id: "u2",
  workshopId: "ws-1",
  role: "usta",
  isActive: true,
  technicianId: null,
  teamId: "t1",
  email: null,
  username: "usta2",
  firstName: "Ali",
  lastName: "Veli",
  team: { name: "Kaporta" },
}
const teamRow = { id: "t1", name: "Kaporta", permissions: [] as string[], members: [{ id: "u2", role: "usta" }] }

function scenario(actor: Actor) {
  sessionPatch.role = "manager"
  dbResponses.set("user.findFirst", (args) => {
    const where = (args as { where: { workshopId?: string } }).where
    if (where.workshopId === undefined) return { role: actor.role, workshopId: "ws-1", team: actor.team ?? null }
    return memberRow
  })
  // `where: { email }` (e-posta çakışması) boş döner; yalnız kimlikle okuma üyeyi verir.
  dbResponses.set("user.findUnique", (args) => ("id" in (args as { where: object }).where ? memberRow : null))
  dbResponses.set("user.findMany", () => [{ id: "u2", role: "usta" }])
  dbResponses.set("workshopTeam.findFirst", () => teamRow)
  dbResponses.set("invite.findUnique", () => inviteRow)
  dbResponses.set("invite.findFirst", () => inviteRow)
  dbResponses.set("workshop.findUnique", () => ({
    name: "Atölye",
    planTier: "pro",
    extraSeats: 5,
    subscriptionStatus: "active",
    approvalStatus: "approved",
    trialEndsAt: null,
    liteFreeGrantedAt: null,
    currentPeriodEnd: new Date(Date.now() + 86_400_000),
  }))
}

const form = (entries: Record<string, string>) => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(entries)) fd.set(k, v)
  return fd
}

type Call = { name: string; run: () => Promise<unknown>; demoted: string }
const calls: Call[] = [
  { name: "updateMemberRoleAction", run: () => team.updateMemberRoleAction("u2", "cirak"), demoted: MEMBER_EDIT_FORBIDDEN },
  { name: "setMemberActiveAction", run: () => team.setMemberActiveAction("u2", false), demoted: MEMBER_EDIT_FORBIDDEN },
  { name: "resetMemberPasswordAction", run: () => team.resetMemberPasswordAction("u2"), demoted: MEMBER_EDIT_FORBIDDEN },
  { name: "setMemberTechnicianAction", run: () => team.setMemberTechnicianAction("u2", null), demoted: MEMBER_EDIT_FORBIDDEN },
  { name: "assignMemberTeamAction", run: () => team.assignMemberTeamAction("u2", "t1"), demoted: MEMBER_EDIT_FORBIDDEN },
  { name: "removeTeamMemberAction", run: () => teams.removeTeamMemberAction("t1", "u2"), demoted: MEMBER_EDIT_FORBIDDEN },
  { name: "addTeamMembersAction", run: () => teams.addTeamMembersAction("t1", ["u2"]), demoted: NOT_ALLOWED },
  {
    name: "saveWorkshopTeamAction",
    run: () => teams.saveWorkshopTeamAction({ id: "t1", name: "Kaporta", description: "", permissions: [] }),
    demoted: NOT_ALLOWED,
  },
  { name: "deleteWorkshopTeamAction", run: () => teams.deleteWorkshopTeamAction("t1"), demoted: NOT_ALLOWED },
  {
    name: "createLocalMemberAction",
    run: () => team.createLocalMemberAction(form({ firstName: "Ali", lastName: "Veli", username: "aliveli", role: "usta" })),
    demoted: CANNOT_ASSIGN,
  },
  {
    name: "inviteMemberAction",
    run: () => team.inviteMemberAction(form({ email: "yeni@example.com", role: "usta" })),
    demoted: CANNOT_ASSIGN,
  },
  { name: "resendInviteAction", run: () => team.resendInviteAction("i1"), demoted: NOT_ALLOWED },
  { name: "revokeInviteAction", run: () => team.revokeInviteAction("i1"), demoted: NOT_ALLOWED },
]

const noWrites = () => expect(writes.filter((w) => WRITE.test(w))).toEqual([])

describe("rütbesi düşürülen aktör kilit altında reddedilir", () => {
  for (const c of calls) {
    test(c.name, async () => {
      scenario({ role: "cirak" })
      expect(await c.run()).toMatchObject({ ok: false, error: c.demoted })
      noWrites()
    })
  }
})

describe("ekip izinleri oturumdan sonra daraltılan müdür kilit altında reddedilir", () => {
  for (const c of calls) {
    test(c.name, async () => {
      scenario({ role: "manager", team: { workshopId: "ws-1", permissions: [] } })
      expect(await c.run()).toMatchObject({ ok: false, error: NOT_ALLOWED })
      noWrites()
    })
  }
})

describe("ekip kapıları taze rütbe ve izne göre karar verir", () => {
  // Rütbesi düşmüş ama ekibi hâlâ team.manage veren aktör: izin yarısı geçer, rütbe yarısı reddeder.
  const demotedWithTeam: Actor = { role: "usta", team: { workshopId: "ws-1", permissions: ["team.manage"] } }

  test("saveWorkshopTeamAction: eşit rütbeli üyesi olan ekibi düzenleyemez", async () => {
    scenario(demotedWithTeam)
    const result = await teams.saveWorkshopTeamAction({ id: "t1", name: "Kaporta", description: "", permissions: [] })
    expect(result).toMatchObject({ ok: false, error: TEAM_RANK })
    noWrites()
  })

  test("deleteWorkshopTeamAction: eşit rütbeli üyesi olan ekibi silemez", async () => {
    scenario(demotedWithTeam)
    expect(await teams.deleteWorkshopTeamAction("t1")).toMatchObject({ ok: false, error: TEAM_RANK })
    noWrites()
  })

  test("saveWorkshopTeamAction (oluşturma): kendi izin kümesini aşan yetki verilemez", async () => {
    scenario(demotedWithTeam)
    const result = await teams.saveWorkshopTeamAction({ name: "Yeni", description: "", permissions: ["billing.manage"] })
    // Oturum müdürü billing.manage'i taşımaz; kilit öncesi hızlı yol da reddeder, ama mesaj aynıdır.
    expect(result).toMatchObject({ ok: false, error: CANNOT_GRANT })
    noWrites()
  })

  test("sahip ekip izninden etkilenmez: kapıyı geçer ve yazar", async () => {
    scenario({ role: "owner", team: { workshopId: "ws-1", permissions: [] } })
    sessionPatch.role = "owner"
    await team.setMemberTechnicianAction("u2", null).catch(() => undefined)
    expect(writes).toContain("user.updateMany")
  })

  test("pozitif kontrol: yetkisi sürdüren müdür yazabilir", async () => {
    scenario({ role: "manager" })
    dbResponses.set("user.updateMany", () => ({ count: 1 }))
    await team.setMemberTechnicianAction("u2", null).catch(() => undefined)
    expect(writes).toContain("user.updateMany")
  })
})

describe("pasif ya da üyeliksiz aktör", () => {
  test("üye ve ekip action'ı MEMBER_EDIT_FORBIDDEN döner", async () => {
    scenario({ role: "manager" })
    dbResponses.set("user.findFirst", (args) =>
      (args as { where: { workshopId?: string } }).where.workshopId === undefined ? null : memberRow
    )
    expect(await team.setMemberTechnicianAction("u2", null)).toMatchObject({ ok: false, error: MEMBER_EDIT_FORBIDDEN })
    expect(await teams.deleteWorkshopTeamAction("t1")).toMatchObject({ ok: false, error: MEMBER_EDIT_FORBIDDEN })
    expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, error: MEMBER_EDIT_FORBIDDEN })
    noWrites()
  })
})

describe("davet geri alma (#1517)", () => {
  test("kilit altında rütbesi düşen müdür daha yüksek rütbeli daveti geri alamaz", async () => {
    scenario({ role: "usta", team: { workshopId: "ws-1", permissions: ["team.manage"] } })
    const managerInvite = { ...inviteRow, role: "manager" }
    dbResponses.set("invite.findUnique", () => managerInvite)
    dbResponses.set("invite.findFirst", () => managerInvite)
    expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, error: CANNOT_ASSIGN })
    noWrites()
  })

  test("kilit altında davet artık beklemede değilse reddedilir", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findFirst", () => ({ role: "usta", status: "accepted" }))
    expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, error: INVITE_GONE })
    noWrites()
  })

  test("yarışı kaybeden geri alma (updateMany 0) reddedilir", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.updateMany", () => ({ count: 0 }))
    expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, error: INVITE_GONE })
    expect(writes).toContain("invite.updateMany")
  })

  test("kilit altında davet yoksa bulunamadı döner", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findFirst", () => null)
    expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, error: "Davet bulunamadı" })
    noWrites()
  })

  test("sağlıklı yol: atölye kapsamlı koşullu güncelleme işlem içinde yapılır", async () => {
    scenario({ role: "manager" })
    const seen: Record<string, { where: { workshopId?: string } }> = {}
    dbResponses.set("invite.findFirst", (args) => {
      seen.findFirst = args as { where: { workshopId?: string } }
      return inviteRow
    })
    dbResponses.set("invite.updateMany", (args) => {
      seen.updateMany = args as { where: { workshopId?: string } }
      return { count: 1 }
    })
    // `revalidatePath` istek dışında fırlatır; sonuç değil yazma sırası denetlenir. Denetim kaydı denetlenmez:
    // başka test dosyaları `@/lib/audit`i süreç genelinde sahteler.
    const result = (await team.revokeInviteAction("i1")) as { error?: string }
    expect(writes).toContain("invite.updateMany")
    expect(writes.indexOf("$transaction")).toBeLessThan(writes.indexOf("invite.updateMany"))
    expect(seen.findFirst.where.workshopId).toBe("ws-1")
    expect(seen.updateMany.where.workshopId).toBe("ws-1")
    expect([INVITE_GONE, NOT_ALLOWED, CANNOT_ASSIGN, MEMBER_EDIT_FORBIDDEN]).not.toContain(result.error)
  })

  test("hızlı yol: beklemede olmayan davet işleme girmeden reddedilir", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findUnique", () => ({ ...inviteRow, status: "accepted" }))
    expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, error: INVITE_GONE })
    expect(writes).not.toContain("$transaction")
  })
})

describe("davet yeniden gönderme (#1520)", () => {
  test("hızlı yoldan sonra kabul edilen davet geri beklemeye alınmaz; yazma yok", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findFirst", () => ({ ...inviteRow, email: "a@b.co", status: "accepted" }))
    expect(await team.resendInviteAction("i1")).toMatchObject({ ok: false, error: INVITE_GONE })
    expect(writes).toContain("$transaction")
    noWrites()
    expect(sideEffects.audit).toEqual([])
    expect(sideEffects.mail).toEqual([])
  })

  test("kilit altında davet yoksa reddedilir; yazma yok", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findFirst", () => null)
    expect(await team.resendInviteAction("i1")).toMatchObject({ ok: false, error: "Davet bulunamadı" })
    noWrites()
  })

  test("yarışı kaybeden yeniden gönderme (updateMany 0) reddedilir", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findFirst", () => ({ ...inviteRow, email: "a@b.co" }))
    dbResponses.set("invite.updateMany", () => ({ count: 0 }))
    expect(await team.resendInviteAction("i1")).toMatchObject({ ok: false, error: INVITE_GONE })
    expect(sideEffects.audit).toEqual([])
    expect(sideEffects.mail).toEqual([])
  })

  test("sağlıklı yol: atölye ve durum koşullu güncelleme işlem içinde yapılır", async () => {
    scenario({ role: "manager" })
    let where: { workshopId?: string; status?: string } = {}
    dbResponses.set("invite.findUnique", () => ({ ...inviteRow, email: "stale@b.co" }))
    dbResponses.set("invite.findFirst", () => ({ ...inviteRow, email: "a@b.co" }))
    dbResponses.set("invite.updateMany", (args) => {
      where = (args as { where: typeof where }).where
      return { count: 1 }
    })
    const result = await team.resendInviteAction("i1")
    expect(result).toMatchObject({ ok: true })
    expect(writes.indexOf("$transaction")).toBeLessThan(writes.indexOf("invite.updateMany"))
    expect(where).toMatchObject({ workshopId: "ws-1", status: "pending" })
    expect(sideEffects.audit).toEqual(["invite_resent"])
    // E-posta alıcısı kilitli satırdan gelir.
    expect(sideEffects.mail).toEqual(["a@b.co"])
  })

  test("süresi dolmuş davet koltuk denetimine girer", async () => {
    scenario({ role: "manager" })
    dbResponses.set("invite.findFirst", () => ({ ...inviteRow, email: "a@b.co", expiresAt: new Date(Date.now() - 1000) }))
    dbResponses.set("invite.updateMany", () => ({ count: 1 }))
    dbResponses.set("user.count", () => 999)
    dbResponses.set("invite.count", () => 999)
    const result = await team.resendInviteAction("i1")
    expect(result).toMatchObject({ ok: false })
    expect((result as { error?: string }).error).not.toBe(INVITE_GONE)
    expect(writes).not.toContain("invite.updateMany")
  })
})
