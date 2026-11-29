import { describe, expect, test } from "bun:test"
import { BRANCH_LAPSE_REDIRECT, branchLapseRedirectTarget, isBranchLapsedUnderActiveAccount } from "./branch-lapse"
import { TECHNICIAN_RESTRICTED_ROLES, isRouteAllowedForTechnician, isTechnicianRestrictedRole } from "@/lib/technician-route-access"
import type { WorkshopPlanFields } from "@/lib/plan"

const day = 86_400_000
const past = new Date(Date.now() - 5 * day)
const future = new Date(Date.now() + 20 * day)

const base: WorkshopPlanFields = {
  planTier: "pro",
  subscriptionStatus: "active",
  approvalStatus: "approved",
  trialEndsAt: null,
  currentPeriodEnd: future,
}
const expiredSub: WorkshopPlanFields = { ...base, subscriptionStatus: "active", currentPeriodEnd: past }
const expiredTrial: WorkshopPlanFields = {
  ...base,
  subscriptionStatus: "trialing",
  trialEndsAt: past,
  currentPeriodEnd: null,
}
const trialingActive: WorkshopPlanFields = {
  ...base,
  subscriptionStatus: "trialing",
  trialEndsAt: future,
  currentPeriodEnd: null,
}

const run = (branch: WorkshopPlanFields, account: WorkshopPlanFields | null, isAccountWorkshop = false) =>
  isBranchLapsedUnderActiveAccount({ isAccountWorkshop, branch, account })

describe("isBranchLapsedUnderActiveAccount", () => {
  test("şube aboneliği bitmiş, hesap aktif → true", () => {
    expect(run(expiredSub, base)).toBe(true)
  })
  test("şube denemesi bitmiş, hesap erişimli denemede → true", () => {
    expect(run(expiredTrial, trialingActive)).toBe(true)
  })
  test("hesap da bitmiş → false", () => {
    expect(run(expiredSub, expiredSub)).toBe(false)
  })
  test("hesap onay bekliyor → false", () => {
    expect(run(expiredSub, { ...base, approvalStatus: "pending" })).toBe(false)
  })
  test("hesap atölyesinin kendisi → false", () => {
    expect(run(expiredSub, base, true)).toBe(false)
  })
  test("şube onay bekliyor / reddedilmiş → false", () => {
    expect(run({ ...base, approvalStatus: "pending" }, base)).toBe(false)
    expect(run({ ...base, approvalStatus: "rejected" }, base)).toBe(false)
  })
  test("şube sağlıklı → false", () => {
    expect(run(base, base)).toBe(false)
  })
  test("hesap yok → false", () => {
    expect(run(expiredSub, null)).toBe(false)
  })
})

describe("branchLapseRedirectTarget", () => {
  test("şube dönemi bitmemiş → klasik zorunlu çıkış", () => {
    expect(branchLapseRedirectTarget({ lapsed: false, isTechnicianRole: false, lockReason: "trial_expired" })).toBe(
      "/login?expired=trial_expired",
    )
  })
  test("sahip/yönetici → /checkout", () => {
    expect(branchLapseRedirectTarget({ lapsed: true, isTechnicianRole: false, lockReason: "subscription_expired" })).toBe(
      BRANCH_LAPSE_REDIRECT,
    )
  })
  test("teknisyen → şube bildirimli çıkış (expired= korunur)", () => {
    expect(branchLapseRedirectTarget({ lapsed: true, isTechnicianRole: true, lockReason: "subscription_expired" })).toBe(
      "/login?expired=subscription_expired&notice=branch_plan_lapsed",
    )
  })
  test("regresyon: kısıtlı roller için hedef asla /checkout değil (yönlendirme döngüsü)", () => {
    for (const role of TECHNICIAN_RESTRICTED_ROLES) {
      const target = branchLapseRedirectTarget({
        lapsed: true,
        isTechnicianRole: isTechnicianRestrictedRole(role),
        lockReason: "trial_expired",
      })
      expect(target).not.toBe("/checkout")
      expect(isRouteAllowedForTechnician(target) || target.startsWith("/login?expired=")).toBe(true)
    }
  })
})
