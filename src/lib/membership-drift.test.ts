import { describe, expect, test } from "bun:test"
import { MEMBERSHIP_DRIFT_QUERY, auditTargetRole, selectAuditMismatches, selectMembershipDrift, type MembershipDriftRow } from "./membership-drift"

const row = (over: Partial<MembershipDriftRow> & { user?: Partial<MembershipDriftRow["user"]> }): MembershipDriftRow => ({
  id: "m1",
  userId: "u1",
  workshopId: "w1",
  role: "owner",
  isActive: true,
  ...over,
  user: { workshopId: "w1", role: "owner", isActive: true, ...over.user },
})

describe("selectMembershipDrift", () => {
  test("ev atölyesinde rol kayması seçilir ve User değeri hedef olur", () => {
    const [d] = selectMembershipDrift([row({ user: { role: "usta" } })])
    expect(d.to).toEqual({ role: "usta", isActive: true })
    expect(d.from).toEqual({ role: "owner", isActive: true })
  })

  test("isActive kayması seçilir", () => {
    expect(selectMembershipDrift([row({ user: { isActive: false } })])).toHaveLength(1)
  })

  test("kaymamış satır ve şube üyeliği (workshopId ≠ User.workshopId) seçilmez", () => {
    expect(
      selectMembershipDrift([row({}), row({ id: "m2", workshopId: "w2", user: { role: "usta" } })])
    ).toEqual([])
  })
})

describe("MEMBERSHIP_DRIFT_QUERY", () => {
  test("kapatılmış şubeleri dışlar (--apply yeniden açmasın)", () => {
    expect(MEMBERSHIP_DRIFT_QUERY.where).toEqual({ workshop: { closedAt: null } })
  })
})

describe("selectAuditMismatches", () => {
  const at = (d: number) => new Date(2026, 0, d)
  const entry = (over: object) => ({
    workshopId: "w1", entityId: "u1", action: "member_role_changed",
    metadataJson: JSON.stringify({ from: "owner", to: "usta" }), createdAt: at(2), ...over,
  })
  const m = { id: "m1", userId: "u1", workshopId: "w1", role: "owner" as const }

  test("ekip {from,to} ve admin {before,after} biçimleri okunur", () => {
    expect(auditTargetRole({ metadataJson: '{"from":"owner","to":"usta"}' })).toBe("usta")
    expect(auditTargetRole({ metadataJson: '{"before":"owner","after":"manager"}' })).toBe("manager")
    expect(auditTargetRole({ metadataJson: "bozuk" })).toBeNull()
  })

  test("en yeni kayıt esas alınır; üyelik farklıysa listelenir (şube dahil)", () => {
    const r = selectAuditMismatches(
      [m],
      [entry({ createdAt: at(1), metadataJson: '{"from":"usta","to":"owner"}' }), entry({})]
    )
    expect(r).toEqual([{ membershipId: "m1", userId: "u1", workshopId: "w1", auditRole: "usta", membershipRole: "owner", auditAt: at(2) }])
  })

  test("uyumlu, kayıtsız ve başka atölyenin kaydı sayılmaz", () => {
    expect(selectAuditMismatches([{ ...m, role: "usta" }], [entry({})])).toEqual([])
    expect(selectAuditMismatches([m], [])).toEqual([])
    expect(selectAuditMismatches([m], [entry({ workshopId: "w2" })])).toEqual([])
    expect(selectAuditMismatches([m], [entry({ action: "baska" })])).toEqual([])
  })
})
