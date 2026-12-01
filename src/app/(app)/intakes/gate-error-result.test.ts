import { beforeEach, expect, mock, test } from "bun:test"
import { gateState, installGateMocks, resetGateMocks, writes } from "@/lib/testing/gate-action-mocks"
import { PlanWriteLockedError } from "@/lib/plan"
import { PasswordChangeRequiredError } from "@/lib/auth-errors"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { PermissionError } from "@/lib/rbac"

/**
 * #1280 — yalnız API route'larının çağırdığı kabul, onay bağlantısı, araç pasaportu,
 * ayarlar ve bildirim şablonu action'larında kapı hatası FIRLAMAZ, `{ error, code,
 * gate }` sonucu döner; route bunu `gateActionResultResponse` ile 403/409/429'a
 * çevirir (#1225 kalıbı). Kapı yine çalışır: yazma yolu hiç çalışmaz.
 */

installGateMocks(mock)

const intakes = await import("@/app/(app)/intakes/actions")
const approval = await import("@/app/(app)/intakes/approval-actions")
const passport = await import("@/app/(app)/vehicles/[id]/passport/actions")
const settings = await import("@/app/(app)/settings/actions")
const notifications = await import("@/app/(app)/settings/notifications/actions")

beforeEach(resetGateMocks)

const fd = () => new FormData()

const calls: [string, () => Promise<unknown>][] = [
  ["createIntakeAction", () => intakes.createIntakeAction(fd())],
  ["updateIntakeDetailsAction", () => intakes.updateIntakeDetailsAction("i1", { customerComplaint: "Ses" })],
  ["addDamageMarkAction", () => intakes.addDamageMarkAction({})],
  ["updateDamageMarkAction", () => intakes.updateDamageMarkAction({ id: "d1" })],
  ["updateDamageInspectionAction", () => intakes.updateDamageInspectionAction({})],
  ["removeDamageMarkAction", () => intakes.removeDamageMarkAction("d1")],
  ["addPhotoAction", () => intakes.addPhotoAction(fd())],
  ["removePhotoAction", () => intakes.removePhotoAction("ph1")],
  ["generateShareLinkAction", () => approval.generateShareLinkAction("i1")],
  ["createPassportTokenAction", () => passport.createPassportTokenAction("v1", {})],
  ["updatePassportTokenAction", () => passport.updatePassportTokenAction("t1", "v1", {})],
  ["deletePassportTokenAction", () => passport.deletePassportTokenAction("t1", "v1")],
  ["updateBusinessProfileAction", () => settings.updateBusinessProfileAction(fd())],
  ["updateBrandingAction", () => settings.updateBrandingAction(fd())],
  ["updateCommunicationSettingsAction", () => settings.updateCommunicationSettingsAction(fd())],
  ["updateWorkingHoursAction", () => settings.updateWorkingHoursAction(fd())],
  ["updateAppointmentRulesAction", () => settings.updateAppointmentRulesAction(fd())],
  ["updatePdfTemplateAction", () => settings.updatePdfTemplateAction(fd())],
  ["saveNotificationTemplateAction", () => notifications.saveNotificationTemplateAction(fd())],
  ["resetNotificationTemplateAction", () => notifications.resetNotificationTemplateAction(fd())],
  ["sendProviderTestAction", () => notifications.sendProviderTestAction(fd())],
]

for (const [name, call] of calls) {
  test(`${name}: plan kilidi fırlamaz, code'lu sonuç döner ve hiçbir şey yazılmaz`, async () => {
    gateState.error = new PlanWriteLockedError("Plan süreniz doldu; salt-okunur moddasınız.", "expired")
    const result = await call()
    expect(result).toMatchObject({
      error: "Plan süreniz doldu; salt-okunur moddasınız.",
      code: "plan_locked",
      gate: true,
    })
    expect(writes).toEqual([])
  })
}

test("geçici şifre ve yetki hatası da sonuca çevrilir", async () => {
  gateState.error = new PasswordChangeRequiredError()
  expect(await intakes.createIntakeAction(fd())).toMatchObject({ code: "password_change_required" })
  gateState.error = new PermissionError("settings.manage")
  expect(await settings.updateBrandingAction(fd())).toMatchObject({ code: "permission_denied" })
})

test("kapalı şube hatası fırlamaya devam eder (hata sınırı tam sayfa kurtarma yapar)", async () => {
  gateState.error = new BranchClosedError()
  await expect(intakes.addPhotoAction(fd())).rejects.toBeInstanceOf(BranchClosedError)
})

test("tanınmayan hata fırlamaya devam eder", async () => {
  gateState.error = new Error("beklenmeyen")
  await expect(passport.deletePassportTokenAction("t1", "v1")).rejects.toThrow("beklenmeyen")
})
