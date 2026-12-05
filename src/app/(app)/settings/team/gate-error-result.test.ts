import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { gateState, installGateMocks, writes } from "@/lib/testing/gate-action-mocks"
import { PlanWriteLockedError } from "@/lib/plan"
import { PasswordChangeRequiredError } from "@/lib/auth-errors"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { PermissionError } from "@/lib/rbac"

/**
 * #1280 — `{ ok }` sonuçlu ekip, takım, şube kapatma ve ek özellik action'larında
 * kapı hatası FIRLAMAZ, `{ ok: false, error, code, gate: true }` sonucu döner
 * (#1225 kalıbının `{ ok }` şekli). Kapı yine çalışır: yazma yolu hiç çalışmaz.
 */

await installGateMocks(mock, { beforeEach, afterAll })

const team = await import("@/app/(app)/settings/team/actions")
const teams = await import("@/app/(app)/settings/members-and-teams/teams/actions")
const plans = await import("@/app/(app)/settings/plans/actions")
const addons = await import("@/app/(app)/billing/addon-actions")

const fd = () => new FormData()

const calls: [string, () => Promise<unknown>][] = [
  ["inviteMemberAction", () => team.inviteMemberAction(fd())],
  ["resendInviteAction", () => team.resendInviteAction("i1")],
  ["revokeInviteAction", () => team.revokeInviteAction("i1")],
  ["updateMemberRoleAction", () => team.updateMemberRoleAction("u2", "usta")],
  ["setMemberActiveAction", () => team.setMemberActiveAction("u2", false)],
  ["createLocalMemberAction", () => team.createLocalMemberAction(fd())],
  ["resetMemberPasswordAction", () => team.resetMemberPasswordAction("u2")],
  ["setMemberTechnicianAction", () => team.setMemberTechnicianAction("u2", null)],
  ["assignMemberTeamAction", () => team.assignMemberTeamAction("u2", "t1")],
  ["addMemberEmailAction", () => team.addMemberEmailAction("u2", "a@b.com")],
  ["resendMemberEmailVerificationAction", () => team.resendMemberEmailVerificationAction("u2")],
  ["cancelMemberEmailVerificationAction", () => team.cancelMemberEmailVerificationAction("u2")],
  ["changeMemberEmailAction", () => team.changeMemberEmailAction("u2", "a@b.com")],
  ["removeMemberEmailAction", () => team.removeMemberEmailAction("u2")],
  [
    "saveWorkshopTeamAction",
    () => teams.saveWorkshopTeamAction({ name: "Kaporta", description: "", permissions: [] }),
  ],
  ["deleteWorkshopTeamAction", () => teams.deleteWorkshopTeamAction("t1")],
  ["addTeamMembersAction", () => teams.addTeamMembersAction("t1", ["u2"])],
  ["removeTeamMemberAction", () => teams.removeTeamMemberAction("t1", "u2")],
  ["closeBranchAction", () => plans.closeBranchAction({ branchId: "b1" })],
  [
    "createAddonOrder",
    () =>
      addons.createAddonOrder({
        items: [{ key: "vin", quantity: 1 }],
        method: "havale",
        invoiceTitle: "Test",
        taxNumber: "1234567890",
      }),
  ],
  ["cancelAddonAtPeriodEnd", () => addons.cancelAddonAtPeriodEnd({ key: "vin" })],
  ["cancelBranchSlotsAtPeriodEnd", () => addons.cancelBranchSlotsAtPeriodEnd({ quantity: 1 })],
  ["resumeAddon", () => addons.resumeAddon({ key: "vin" })],
]

for (const [name, call] of calls) {
  test(`${name}: plan kilidi fırlamaz, ok:false + code'lu sonuç döner ve hiçbir şey yazılmaz`, async () => {
    gateState.error = new PlanWriteLockedError("Plan süreniz doldu; salt-okunur moddasınız.", "expired")
    const result = await call()
    expect(result).toMatchObject({
      ok: false,
      error: "Plan süreniz doldu; salt-okunur moddasınız.",
      code: "plan_locked",
      gate: true,
    })
    expect(writes).toEqual([])
  })
}

test("geçici şifre ve yetki hatası da sonuca çevrilir", async () => {
  gateState.error = new PasswordChangeRequiredError()
  expect(await team.revokeInviteAction("i1")).toMatchObject({ ok: false, code: "password_change_required" })
  gateState.error = new PermissionError("team.manage")
  expect(await teams.deleteWorkshopTeamAction("t1")).toMatchObject({ ok: false, code: "permission_denied" })
})

test("kapalı şube hatası fırlamaya devam eder (hata sınırı tam sayfa kurtarma yapar)", async () => {
  gateState.error = new BranchClosedError()
  await expect(plans.closeBranchAction({ branchId: "b1" })).rejects.toBeInstanceOf(BranchClosedError)
})

test("tanınmayan hata fırlamaya devam eder", async () => {
  gateState.error = new Error("beklenmeyen")
  await expect(addons.resumeAddon({ key: "vin" })).rejects.toThrow("beklenmeyen")
})
