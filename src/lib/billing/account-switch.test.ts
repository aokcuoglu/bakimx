import { describe, expect, test } from "bun:test"
import { canSwitchToAccountWorkshop } from "./account-switch"

const ok = {
  isAccountWorkshop: false,
  isImpersonating: false,
  membership: { role: "owner", workshop: { kind: "customer", approvalStatus: "approved" } },
}

describe("canSwitchToAccountWorkshop (#1132)", () => {
  test("aktif üyelikte geçişe izin verir", () => {
    expect(canSwitchToAccountWorkshop(ok)).toBe(true)
  })
  test("manager gibi billing.manage olmayan roller de görür", () => {
    expect(canSwitchToAccountWorkshop({ ...ok, membership: { ...ok.membership, role: "advisor" } })).toBe(true)
  })
  test("hesap atölyesinde gizli", () => {
    expect(canSwitchToAccountWorkshop({ ...ok, isAccountWorkshop: true })).toBe(false)
  })
  test("taklit modunda gizli", () => {
    expect(canSwitchToAccountWorkshop({ ...ok, isImpersonating: true })).toBe(false)
  })
  test("üyelik yoksa gizli", () => {
    expect(canSwitchToAccountWorkshop({ ...ok, membership: null })).toBe(false)
  })
  test("müşteri atölyesi değilse gizli", () => {
    expect(
      canSwitchToAccountWorkshop({ ...ok, membership: { role: "owner", workshop: { kind: "internal", approvalStatus: "approved" } } }),
    ).toBe(false)
  })
  test("askıya alınmış (rejected) atölyede gizli", () => {
    expect(
      canSwitchToAccountWorkshop({ ...ok, membership: { role: "owner", workshop: { kind: "customer", approvalStatus: "rejected" } } }),
    ).toBe(false)
  })
  test("teknisyen kısıtlı rolde gizli", () => {
    expect(canSwitchToAccountWorkshop({ ...ok, membership: { ...ok.membership, role: "usta" } })).toBe(false)
  })
})
