import { describe, expect, test } from "bun:test"
import { selectMembershipDrift, type MembershipDriftRow } from "./membership-drift"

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
    const [d] = selectMembershipDrift([row({ user: { role: "technician" } })])
    expect(d.to).toEqual({ role: "technician", isActive: true })
    expect(d.from).toEqual({ role: "owner", isActive: true })
  })

  test("isActive kayması seçilir", () => {
    expect(selectMembershipDrift([row({ user: { isActive: false } })])).toHaveLength(1)
  })

  test("kaymamış satır ve şube üyeliği (workshopId ≠ User.workshopId) seçilmez", () => {
    expect(
      selectMembershipDrift([row({}), row({ id: "m2", workshopId: "w2", user: { role: "technician" } })])
    ).toEqual([])
  })
})
