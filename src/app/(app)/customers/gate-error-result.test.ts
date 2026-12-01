import { beforeEach, expect, mock, test } from "bun:test"
import { gateState, installGateMocks, resetGateMocks, writes } from "@/lib/testing/gate-action-mocks"
import { PlanWriteLockedError } from "@/lib/plan"
import { PasswordChangeRequiredError } from "@/lib/auth-errors"
import { BranchClosedError } from "@/lib/branches/branch-open"
import { PermissionError } from "@/lib/rbac"

/**
 * #1225 — kapı hatası action'dan FIRLAMAZ, `{ error, code }` sonucu döner; böylece
 * form onu Alert/toast ile gösterir (üretimde fırlayan hata maskelenip genel hata
 * ekranına düşüyordu). Kapı yine çalışır: yazma yolu hiç çalışmaz.
 */

installGateMocks(mock)

const customers = await import("@/app/(app)/customers/actions")
const vehicles = await import("@/app/(app)/vehicles/actions")
const orders = await import("@/app/(app)/orders/actions")

beforeEach(resetGateMocks)

const calls: [string, () => Promise<unknown>][] = [
  ["createCustomerAction", () => customers.createCustomerAction(new FormData())],
  ["updateCustomerAction", () => customers.updateCustomerAction("c1", new FormData())],
  ["createVehicleAction", () => vehicles.createVehicleAction(new FormData())],
  ["updateVehicleAction", () => vehicles.updateVehicleAction("v1", new FormData())],
  ["createServiceOrderAction", () => orders.createServiceOrderAction("i1")],
  ["updateOrderMetaAction", () => orders.updateOrderMetaAction("o1", new FormData())],
  ["addOrderItemAction", () => orders.addOrderItemAction(new FormData())],
  ["deleteCustomerAction", () => customers.deleteCustomerAction("c1")],
  ["mergeCustomersAction", () => customers.mergeCustomersAction("c1", ["c2"])],
  ["updateCustomerContactAction", () => customers.updateCustomerContactAction("c1", new FormData())],
  ["reopenDeliveredOrderAction", () => orders.reopenDeliveredOrderAction("o1", "neden")],
  ["removePurchaseItemAction", () => orders.removePurchaseItemAction("i1", "o1")],
  ["changeVehicleOwnerAction", () => vehicles.changeVehicleOwnerAction("v1", "c1")],
  ["linkVehicleCatalogAction", () => vehicles.linkVehicleCatalogAction("v1", { catalogVehicleTypeId: 1 })],
  ["confirmVehicleVinAction", () => vehicles.confirmVehicleVinAction("v1")],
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
  expect(await customers.createCustomerAction(new FormData())).toMatchObject({ code: "password_change_required" })
  gateState.error = new PermissionError("records.create")
  expect(await vehicles.createVehicleAction(new FormData())).toMatchObject({ code: "permission_denied" })
})

test("kapalı şube hatası fırlamaya devam eder (hata sınırı tam sayfa kurtarma yapar)", async () => {
  gateState.error = new BranchClosedError()
  await expect(customers.createCustomerAction(new FormData())).rejects.toBeInstanceOf(BranchClosedError)
})

test("tanınmayan hata fırlamaya devam eder", async () => {
  gateState.error = new Error("beklenmeyen")
  await expect(vehicles.updateVehicleAction("v1", new FormData())).rejects.toThrow("beklenmeyen")
})
