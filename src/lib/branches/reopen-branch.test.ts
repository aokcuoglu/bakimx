import { describe, expect, test } from "bun:test"
import {
  BRANCH_REOPEN_ERRORS,
  evaluateBranchReopenEligibility,
  parseBranchClosedAudit,
  splitBranchCounts,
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
    })
  })

  test("bozuk, boş ve beklenmeyen biçim boş sonuç verir", () => {
    const empty = { deactivatedMembershipIds: [], deactivatedUserIds: [], repointedUserIds: [] }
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
