import { describe, expect, test } from "bun:test"
import {
  BRANCH_REOPEN_ERRORS,
  evaluateBranchReopenEligibility,
  parseBranchClosedAudit,
  planBranchReopenRestores,
  splitBranchCounts,
  type BranchClosedAudit,
  type BranchReopenRestoreInput,
  type BranchReopenUserRow,
} from "./reopen-branch"

const freeSlots = { used: 1, limit: 2, pendingCancel: 0, canCreate: true }
const base = {
  branchId: "b1",
  accountWorkshopId: "acc",
  organizationId: "org",
  target: { kind: "customer", organizationId: "org", closedAt: new Date("2026-11-01") },
  slots: freeSlots,
}

describe("evaluateBranchReopenEligibility", () => {
  test("kapalı şube ve boş hak: izin", () => {
    expect(evaluateBranchReopenEligibility(base)).toEqual({ ok: true })
  })

  test("olmayan, başka kuruluşun ve müşteri olmayan hedef: not_found", () => {
    expect(evaluateBranchReopenEligibility({ ...base, target: null })).toMatchObject({ reason: "not_found" })
    expect(
      evaluateBranchReopenEligibility({ ...base, target: { ...base.target, organizationId: "other" } }),
    ).toMatchObject({ reason: "not_found" })
    expect(evaluateBranchReopenEligibility({ ...base, target: { ...base.target, kind: "internal" } })).toMatchObject({
      reason: "not_found",
    })
    expect(evaluateBranchReopenEligibility({ ...base, organizationId: null })).toMatchObject({ reason: "not_found" })
  })

  test("ana şube: is_account", () => {
    expect(evaluateBranchReopenEligibility({ ...base, branchId: "acc" })).toMatchObject({ reason: "is_account" })
  })

  test("zaten açık şube: not_closed, hak dolu olsa bile", () => {
    const open = { ...base, target: { ...base.target, closedAt: null }, slots: { ...freeSlots, canCreate: false } }
    expect(evaluateBranchReopenEligibility(open)).toMatchObject({ reason: "not_closed" })
  })

  test("hak yok: no_slot, kullanım/limit metinde", () => {
    const res = evaluateBranchReopenEligibility({ ...base, slots: { used: 2, limit: 2, pendingCancel: 0, canCreate: false } })
    expect(res).toEqual({
      ok: false,
      reason: "no_slot",
      error: "Şube hakkı yetersiz (2/2). Önce hesabın ek şube hakkını artırın.",
    })
  })

  test("bekleyen iptal varsa metin bunu söyler", () => {
    const text = BRANCH_REOPEN_ERRORS.no_slot({ used: 1, limit: 1, pendingCancel: 2 })
    expect(text).toContain("(1/1)")
    expect(text).toContain("2 şube hakkı")
  })
})

describe("parseBranchClosedAudit", () => {
  test("kapatma kaydından üyelik, kullanıcı ve taşınan kullanıcıları okur", () => {
    const json = JSON.stringify({
      deactivatedMembershipIds: ["m1", "m2"],
      deactivatedUserIds: ["u1"],
      repointedUsers: [{ userId: "u2", workshopId: "b2", role: "staff" }],
    })
    expect(parseBranchClosedAudit(json)).toEqual({
      deactivatedMembershipIds: ["m1", "m2"],
      deactivatedUserIds: ["u1"],
      repointedUserIds: ["u2"],
      repointedUsers: [{ userId: "u2", workshopId: "b2" }],
      clearedLinks: [],
    })
  })

  test("bozuk, boş ve beklenmeyen biçim boş sonuç verir", () => {
    const empty = { deactivatedMembershipIds: [], deactivatedUserIds: [], repointedUserIds: [], repointedUsers: [], clearedLinks: [] }
    expect(parseBranchClosedAudit("{bozuk")).toEqual(empty)
    expect(parseBranchClosedAudit(null)).toEqual(empty)
    expect(parseBranchClosedAudit("42")).toEqual(empty)
    expect(parseBranchClosedAudit(JSON.stringify({ deactivatedUserIds: "u1", repointedUsers: [null, 3] }))).toEqual(empty)
  })
})

describe("splitBranchCounts", () => {
  test("açık ve kapalıyı ayrı sayar", () => {
    expect(splitBranchCounts([{ closedAt: null }, { closedAt: new Date() }, { closedAt: "2026-01-01" }])).toEqual({
      open: 1,
      closed: 2,
    })
    expect(splitBranchCounts([])).toEqual({ open: 0, closed: 0 })
  })
})

describe("parseBranchClosedAudit — #1511 alanları", () => {
  test("taşınan kullanıcıları ve temizlenen bağları okur, bozuk girdiyi atar", () => {
    const audit = parseBranchClosedAudit(
      JSON.stringify({
        repointedUsers: [
          { userId: "u1", workshopId: "w2", clearedTeamId: "t1", clearedTechnicianId: 5 },
          { userId: "u1", workshopId: "w3" },
          { userId: "u2" },
          { workshopId: "w2" },
          "x",
        ],
        clearedLinks: [{ userId: "u3", clearedTechnicianId: "p1" }, { userId: 9 }, { userId: "u3" }],
      }),
    )
    expect(audit.repointedUsers).toEqual([{ userId: "u1", workshopId: "w2", clearedTeamId: "t1" }])
    expect(audit.clearedLinks).toEqual([{ userId: "u3", clearedTechnicianId: "p1" }])
  })

  test("#1504 öncesi kayıt clearedLinks olmadan boş okunur", () => {
    expect(parseBranchClosedAudit(JSON.stringify({ repointedUsers: [{ userId: "u1", workshopId: "w2" }] })).clearedLinks).toEqual([])
  })
})

describe("planBranchReopenRestores", () => {
  const user = (over: Partial<BranchReopenUserRow> = {}): BranchReopenUserRow => ({
    id: "u1",
    workshopId: "w2",
    isActive: true,
    username: null,
    teamId: null,
    technicianId: null,
    ...over,
  })
  const audit = (over: Partial<BranchClosedAudit> = {}): BranchClosedAudit => ({
    deactivatedMembershipIds: [],
    deactivatedUserIds: [],
    repointedUserIds: [],
    repointedUsers: [{ userId: "u1", workshopId: "w2", clearedTeamId: "t1", clearedTechnicianId: "p1" }],
    clearedLinks: [],
    ...over,
  })
  const plan = (over: Partial<BranchReopenRestoreInput> = {}) =>
    planBranchReopenRestores({
      branchId: "b",
      accountWorkshopIds: ["acc", "b", "w2"],
      audit: audit(),
      users: [user()],
      activeBranchMemberships: [{ userId: "u1", role: "usta" }],
      branchTeamIds: ["t1"],
      branchTechnicianIds: ["p1"],
      linkableTechnicianIds: ["p1"],
      ...over,
    })

  test("ev atölyesi üyelik rolüyle döner, ekip ve personel bağlanır", () => {
    expect(plan()).toEqual({
      homes: [{ userId: "u1", fromWorkshopId: "w2", role: "usta" }],
      links: [{ userId: "u1", teamId: "t1", technicianId: "p1" }],
      skipped: [],
    })
  })

  const homeSkip = (over: Partial<BranchReopenRestoreInput>, reason: string) => {
    const p = plan(over)
    expect(p.homes).toEqual([])
    expect(p.links).toEqual([])
    expect(p.skipped[0]).toEqual({ userId: "u1", kind: "home", reason })
  }

  test("ev atölyesi dönmeyen kullanıcının bağları da dönmez", () => {
    homeSkip({ users: [user({ workshopId: "acc" })] }, "moved")
    expect(plan({ users: [user({ workshopId: "acc" })] }).skipped.map((s) => s.reason)).toEqual([
      "moved",
      "home_not_restored",
      "home_not_restored",
    ])
  })

  test("atlama nedenleri", () => {
    homeSkip({ users: [] }, "missing_user")
    homeSkip({ users: [user({ isActive: false })] }, "inactive")
    homeSkip({ users: [user({ username: "usta1" })] }, "username_user")
    homeSkip({ accountWorkshopIds: ["acc", "b"] }, "foreign_workshop")
    homeSkip({ activeBranchMemberships: [] }, "no_branch_membership")
    homeSkip({ users: [user({ technicianId: "other" })] }, "linked_elsewhere")
  })

  test("hesap sınırı dışındaki kullanıcı yalnız foreign_workshop alır, başka olgu sızmaz", () => {
    const p = plan({ users: [user({ workshopId: "outside", isActive: false, username: "x" })], audit: audit({ repointedUsers: [{ userId: "u1", workshopId: "outside" }] }) })
    expect(p.skipped).toEqual([{ userId: "u1", kind: "home", reason: "foreign_workshop" }])
  })

  test("dolu ekip korunur, başka atölyenin ekibi bağlanmaz", () => {
    expect(plan({ users: [user({ teamId: "mine" })] }).skipped).toContainEqual({ userId: "u1", kind: "team", reason: "occupied" })
    expect(plan({ branchTeamIds: [] }).skipped).toContainEqual({ userId: "u1", kind: "team", reason: "not_in_branch" })
  })

  test("personel: başkasına bağlı 'taken', şubede olmayan 'not_in_branch', aynı kaydı iki kullanıcı isteyince ikincisi 'taken'", () => {
    expect(plan({ linkableTechnicianIds: [] }).skipped).toContainEqual({ userId: "u1", kind: "technician", reason: "taken" })
    expect(plan({ branchTechnicianIds: [], linkableTechnicianIds: [] }).skipped).toContainEqual({
      userId: "u1",
      kind: "technician",
      reason: "not_in_branch",
    })
    const two = plan({
      audit: audit({
        repointedUsers: [
          { userId: "u1", workshopId: "w2", clearedTechnicianId: "p1" },
          { userId: "u2", workshopId: "w2", clearedTechnicianId: "p1" },
        ],
      }),
      users: [user(), user({ id: "u2" })],
      activeBranchMemberships: [
        { userId: "u1", role: "usta" },
        { userId: "u2", role: "usta" },
      ],
    })
    expect(two.links).toEqual([{ userId: "u1", technicianId: "p1" }])
    expect(two.skipped).toEqual([{ userId: "u2", kind: "technician", reason: "taken" }])
  })

  test("clearedLinks: ev atölyesi başka yerde, yalnız ekip döner; hesap dışı kullanıcı atlanır", () => {
    const p = plan({
      audit: audit({
        repointedUsers: [],
        clearedLinks: [
          { userId: "u1", clearedTeamId: "t1", clearedTechnicianId: "p1" },
          { userId: "u2", clearedTeamId: "t1" },
        ],
      }),
      users: [user(), user({ id: "u2", workshopId: "outside" })],
    })
    expect(p.homes).toEqual([])
    expect(p.links).toEqual([{ userId: "u1", teamId: "t1" }])
    expect(p.skipped).toEqual([
      { userId: "u2", kind: "team", reason: "foreign_workshop" },
      { userId: "u1", kind: "technician", reason: "home_elsewhere" },
    ])
  })
})
