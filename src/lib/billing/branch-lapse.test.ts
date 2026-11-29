import { describe, expect, test } from "bun:test"
import {
  BRANCH_LAPSE_REDIRECT,
  branchHealRedirectTarget,
  branchLapseRedirectTarget,
  isBranchLapsedUnderActiveAccount,
  planBranchHeal,
  type BranchInheritedPlan,
} from "./branch-lapse"
import { BRANCH_INHERITED_PLAN_FIELDS } from "./branch-plan-sync"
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

describe("planBranchHeal (#1108)", () => {
  const inherit = (p: WorkshopPlanFields, extra: Partial<BranchInheritedPlan> = {}): WorkshopPlanFields & BranchInheritedPlan => ({
    ...p,
    billingCycle: "monthly",
    trialStartedAt: null,
    ...extra,
  })
  const accountActive = inherit(base, { billingCycle: "yearly" })
  const heal = (branch: WorkshopPlanFields & BranchInheritedPlan, account: (WorkshopPlanFields & BranchInheritedPlan) | null, isAccountWorkshop = false) =>
    planBranchHeal({ isAccountWorkshop, branch, account })

  test("bitmiş abonelikli şube + aktif hesap → yalnız altı alan yazılır", () => {
    const d = heal(inherit(expiredSub), accountActive)
    expect(d.heal).toBe(true)
    if (!d.heal) return
    expect(Object.keys(d.data).sort()).toEqual([...BRANCH_INHERITED_PLAN_FIELDS].sort())
    for (const f of ["approvalStatus", "extraSeats", "liteFreeGrantedAt", "addons", "extraBranchSlots"]) {
      expect(f in d.data).toBe(false)
    }
    expect(d.changed.sort()).toEqual(["billingCycle", "currentPeriodEnd"])
  })

  test("bitmiş deneme + denemedeki hesap → onarılır", () => {
    expect(heal(inherit(expiredTrial), inherit(trialingActive)).heal).toBe(true)
  })

  test("hesap bitmiş ya da onay bekliyor → account_locked", () => {
    expect(heal(inherit(expiredSub), inherit(expiredSub))).toEqual({ heal: false, reason: "account_locked" })
    expect(heal(inherit(expiredSub), inherit({ ...base, approvalStatus: "pending" }))).toEqual({
      heal: false,
      reason: "account_locked",
    })
  })

  test("şube onay bekliyor/reddedilmiş → not_lapsed (onay devralınmaz)", () => {
    for (const approvalStatus of ["pending", "rejected"] as const) {
      expect(heal(inherit({ ...expiredSub, approvalStatus }), accountActive)).toEqual({ heal: false, reason: "not_lapsed" })
    }
  })

  test("şube zaten erişimde → not_lapsed", () => {
    expect(heal(inherit(base), accountActive)).toEqual({ heal: false, reason: "not_lapsed" })
  })

  test("hesap atölyesi ve hesapsız durum", () => {
    expect(heal(inherit(expiredSub), accountActive, true)).toEqual({ heal: false, reason: "account_workshop" })
    expect(heal(inherit(expiredSub), null)).toEqual({ heal: false, reason: "account_missing" })
  })

  test("Lite hakkı devralınmadığından onarım sonrası da kilitliyse yazılmaz → still_locked", () => {
    const liteLifetimeAccount = inherit({ ...base, planTier: "lite", subscriptionStatus: "expired", currentPeriodEnd: null, liteFreeGrantedAt: new Date("2026-01-01") })
    const branch = inherit({ ...expiredSub, planTier: "pro" })
    const d = heal(branch, liteLifetimeAccount)
    expect(d.heal).toBe(false)
  })

  test("tarihler getTime ile karşılaştırılır: aynı an, ayrı Date nesnesi → değişmiş sayılmaz", () => {
    const sameMs = Date.now() - 3 * 86_400_000
    const d = heal(
      inherit(expiredSub, { trialStartedAt: new Date(sameMs) }),
      inherit(base, { billingCycle: "yearly", trialStartedAt: new Date(sameMs) }),
    )
    expect(d.heal).toBe(true)
    if (!d.heal) return
    expect(d.changed).not.toContain("trialStartedAt")
    expect(d.changed).toContain("billingCycle")
  })
})

describe("şube kayması ve Lite kararları (#1128)", () => {
  const inherit = (p: WorkshopPlanFields, extra: Partial<BranchInheritedPlan> = {}): WorkshopPlanFields & BranchInheritedPlan => ({
    ...p,
    billingCycle: "monthly",
    trialStartedAt: null,
    ...extra,
  })

  test("liteFreeGrantedAt devralınan alanlarda değil", () => {
    expect((BRANCH_INHERITED_PLAN_FIELDS as readonly string[]).includes("liteFreeGrantedAt")).toBe(false)
  })

  test("kilitli olmayan şubenin dönemi hesaptan uzunsa dokunulmaz (kilitlemeyen kayma)", () => {
    const longer = new Date(future.getTime() + 300 * day)
    const branch = inherit({ ...base, subscriptionStatus: "active", currentPeriodEnd: longer }, { billingCycle: "yearly" })
    const account = inherit({ ...base, subscriptionStatus: "active", currentPeriodEnd: future })
    expect(planBranchHeal({ isAccountWorkshop: false, branch, account })).toEqual({ heal: false, reason: "not_lapsed" })
  })

  test("ömür boyu Lite hesabın durumu kilitliyse şube still_locked kalır (damga devralınmaz)", () => {
    const account = inherit({ ...base, planTier: "lite", subscriptionStatus: "expired", currentPeriodEnd: null, liteFreeGrantedAt: new Date("2026-01-01") })
    const branch = inherit({ ...expiredSub, planTier: "pro" })
    expect(planBranchHeal({ isAccountWorkshop: false, branch, account })).toEqual({ heal: false, reason: "still_locked" })
  })

  test("ömür boyu Lite hesap active + dönemsizse şube altı alanla onarılır, damga yazılmaz", () => {
    const account = inherit({ ...base, planTier: "lite", subscriptionStatus: "active", currentPeriodEnd: null, liteFreeGrantedAt: new Date("2026-01-01") })
    const branch = inherit({ ...expiredSub, planTier: "pro" })
    const d = planBranchHeal({ isAccountWorkshop: false, branch, account })
    expect(d.heal).toBe(true)
    if (!d.heal) return
    expect(d.data).toMatchObject({ planTier: "lite", subscriptionStatus: "active", currentPeriodEnd: null })
    expect("liteFreeGrantedAt" in d.data).toBe(false)
  })
})

describe("branchHealRedirectTarget", () => {
  test("rol ana sayfası", () => {
    expect(branchHealRedirectTarget({ isTechnicianRole: true })).toBe("/technician")
    expect(branchHealRedirectTarget({ isTechnicianRole: false })).toBe("/dashboard")
  })
})
