import { beforeEach, expect, mock, test } from "bun:test"
import { gateState, installGateMocks, resetGateMocks, writes } from "@/lib/testing/gate-action-mocks"
import { PlanWriteLockedError } from "@/lib/plan"
import { PasswordChangeRequiredError } from "@/lib/auth-errors"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { PermissionError } from "@/lib/rbac"

/**
 * #1280 — parça, işçilik, tedarikçi, teklif, randevu, takvim ve hatırlatma
 * action'larında kapı hatası FIRLAMAZ, `{ error, code, gate }` sonucu döner (#1225
 * kalıbı). Kapı yine çalışır: yazma yolu hiç çalışmaz. Yalnız redirect eden
 * hatırlatma action'ları da artık kapı sonucunu döndürür.
 */

installGateMocks(mock)

const parts = await import("@/app/(app)/parts/actions")
const labor = await import("@/app/(app)/parts/labor-actions")
const suppliers = await import("@/app/(app)/suppliers/actions")
const quotes = await import("@/app/(app)/quotes/actions")
const appointments = await import("@/app/(app)/appointments/actions")
const calendar = await import("@/app/(app)/calendar/actions")
const reminders = await import("@/app/(app)/reminders/actions")

beforeEach(resetGateMocks)

const fd = () => new FormData()

const calls: [string, () => Promise<unknown>][] = [
  ["createPartAction", () => parts.createPartAction(fd())],
  ["createQuickPartAction", () => parts.createQuickPartAction(fd())],
  ["updatePartAction", () => parts.updatePartAction("p1", fd())],
  ["deactivatePartAction", () => parts.deactivatePartAction("p1")],
  ["reactivatePartAction", () => parts.reactivatePartAction("p1")],
  ["deletePartAction", () => parts.deletePartAction("p1")],
  ["createStockMovementAction", () => parts.createStockMovementAction(fd())],
  ["createLaborItemAction", () => labor.createLaborItemAction({ name: "Balata" })],
  ["updateLaborItemAction", () => labor.updateLaborItemAction("l1", { name: "Balata" })],
  ["deactivateLaborItemAction", () => labor.deactivateLaborItemAction("l1")],
  ["deleteLaborItemAction", () => labor.deleteLaborItemAction("l1")],
  ["importLaborPresetsAction", () => labor.importLaborPresetsAction(["Balata"])],
  ["createSupplierAction", () => suppliers.createSupplierAction(fd())],
  ["updateSupplierAction", () => suppliers.updateSupplierAction("s1", fd())],
  ["deactivateSupplierAction", () => suppliers.deactivateSupplierAction("s1")],
  ["reactivateSupplierAction", () => suppliers.reactivateSupplierAction("s1")],
  ["deleteSupplierAction", () => suppliers.deleteSupplierAction("s1")],
  ["createQuoteAction", () => quotes.createQuoteAction(fd())],
  ["updateQuoteStatusAction", () => quotes.updateQuoteStatusAction(fd())],
  ["convertQuoteToWorkOrderAction", () => quotes.convertQuoteToWorkOrderAction(fd())],
  ["createAppointmentAction", () => appointments.createAppointmentAction(fd())],
  ["updateAppointmentStatusAction", () => appointments.updateAppointmentStatusAction(fd())],
  ["convertAppointmentToWorkOrderAction", () => appointments.convertAppointmentToWorkOrderAction(fd())],
  ["checkRemindersAction", () => calendar.checkRemindersAction()],
  ["createReminderAction", () => reminders.createReminderAction(fd())],
  ["updateReminderAction", () => reminders.updateReminderAction(fd())],
  ["completeReminderAction", () => reminders.completeReminderAction(fd())],
  ["postponeReminderAction", () => reminders.postponeReminderAction(fd())],
  ["cancelReminderAction", () => reminders.cancelReminderAction(fd())],
  ["createAppointmentFromReminderAction", () => reminders.createAppointmentFromReminderAction(fd())],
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

test("yalnız redirect eden hatırlatma action'ları kapıda sonucu döndürür (redirect'e ulaşmaz)", async () => {
  gateState.error = new PermissionError("records.create")
  expect(await reminders.createReminderAction(fd())).toMatchObject({ code: "permission_denied", gate: true })
  expect(await reminders.updateReminderAction(fd())).toMatchObject({ code: "permission_denied", gate: true })
})

test("geçici şifre ve yetki hatası da sonuca çevrilir", async () => {
  gateState.error = new PasswordChangeRequiredError()
  expect(await parts.createPartAction(fd())).toMatchObject({ code: "password_change_required" })
  gateState.error = new PermissionError("catalog.manage")
  expect(await suppliers.createSupplierAction(fd())).toMatchObject({ code: "permission_denied" })
})

test("kapalı şube hatası fırlamaya devam eder (hata sınırı tam sayfa kurtarma yapar)", async () => {
  gateState.error = new BranchClosedError()
  await expect(quotes.createQuoteAction(fd())).rejects.toBeInstanceOf(BranchClosedError)
})

test("tanınmayan hata fırlamaya devam eder", async () => {
  gateState.error = new Error("beklenmeyen")
  await expect(appointments.createAppointmentAction(fd())).rejects.toThrow("beklenmeyen")
})
