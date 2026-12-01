import { beforeEach, expect, mock, test } from "bun:test"
import { gateState, installGateMocks, resetGateMocks, writes } from "@/lib/testing/gate-action-mocks"
import { PlanWriteLockedError } from "@/lib/plan"
import { PasswordChangeRequiredError } from "@/lib/auth-errors"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { PermissionError } from "@/lib/rbac"

/**
 * #1280 — usta ekranı ve kasa tahsilatı action'larında kapı hatası FIRLAMAZ,
 * `{ error, code, gate }` sonucu döner (#1225 kalıbı). Kapı
 * `@/lib/technician/feature-auth` / `@/lib/cashbox/feature-auth` üzerinden dinamik
 * içe aktarılır; o modüller sahte `@/lib/auth` ile çözülür. Kapı yine çalışır:
 * yazma yolu hiç çalışmaz.
 */

installGateMocks(mock)

const technician = await import("@/app/(app)/technician/actions")
const cashbox = await import("@/app/(app)/cashbox/actions")

beforeEach(resetGateMocks)

const fd = () => new FormData()

const calls: [string, () => Promise<unknown>][] = [
  ["assignTechnicianAction", () => technician.assignTechnicianAction("x1", "x1")],
  ["unassignTechnicianAction", () => technician.unassignTechnicianAction("x1")],
  ["startWorkWithTimerAction", () => technician.startWorkWithTimerAction("x1")],
  ["holdWorkAction", () => technician.holdWorkAction("x1")],
  ["completeWorkAction", () => technician.completeWorkAction("x1")],
  ["addChecklistItemAction", () => technician.addChecklistItemAction(fd())],
  ["toggleChecklistItemAction", () => technician.toggleChecklistItemAction("x1", true)],
  ["completeAllChecklistItemsAction", () => technician.completeAllChecklistItemsAction("x1", "genel")],
  ["uncompleteAllChecklistItemsAction", () => technician.uncompleteAllChecklistItemsAction("x1", "genel")],
  ["updateChecklistNoteAction", () => technician.updateChecklistNoteAction("x1", "not")],
  ["deleteChecklistItemAction", () => technician.deleteChecklistItemAction("x1")],
  ["restoreChecklistItemAction", () => technician.restoreChecklistItemAction("x1")],
  ["addInternalNoteAction", () => technician.addInternalNoteAction(fd())],
  ["deleteInternalNoteAction", () => technician.deleteInternalNoteAction("x1")],
  ["createPartsRequestAction", () => technician.createPartsRequestAction(fd())],
  ["updatePartsRequestStatusAction", () => technician.updatePartsRequestStatusAction("x1", "ordered")],
  ["stopLaborSessionAction", () => technician.stopLaborSessionAction("x1", "not")],
  ["updateLaborSessionAction", () => technician.updateLaborSessionAction("x1", fd())],
  ["toggleOrderItemCompletedAction", () => technician.toggleOrderItemCompletedAction("x1", true)],
  ["completeAllOrderItemsAction", () => technician.completeAllOrderItemsAction("x1")],
  ["uncompleteAllOrderItemsAction", () => technician.uncompleteAllOrderItemsAction("x1")],
  ["convertPartsRequestToOrderItemAction", () => technician.convertPartsRequestToOrderItemAction("x1")],
  ["updatePartsRequestAction", () => technician.updatePartsRequestAction("x1", fd())],
  ["cancelPartsRequestAction", () => technician.cancelPartsRequestAction("x1", "not")],
  ["reopenPartsRequestAction", () => technician.reopenPartsRequestAction("x1")],
  ["createCollectionAction", () => cashbox.createCollectionAction(fd())],
  ["cancelCollectionAction", () => cashbox.cancelCollectionAction("c1", "not")],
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
  expect(await technician.startWorkWithTimerAction("x1")).toMatchObject({ code: "password_change_required" })
  gateState.error = new PermissionError("order.edit")
  expect(await technician.addInternalNoteAction(fd())).toMatchObject({ code: "permission_denied" })
})

test("kapalı şube hatası fırlamaya devam eder (hata sınırı tam sayfa kurtarma yapar)", async () => {
  gateState.error = new BranchClosedError()
  await expect(technician.holdWorkAction("x1")).rejects.toBeInstanceOf(BranchClosedError)
})

test("tanınmayan hata fırlamaya devam eder", async () => {
  gateState.error = new Error("beklenmeyen")
  await expect(technician.completeWorkAction("x1")).rejects.toThrow("beklenmeyen")
  await expect(cashbox.cancelCollectionAction("c1")).rejects.toThrow("beklenmeyen")
})
