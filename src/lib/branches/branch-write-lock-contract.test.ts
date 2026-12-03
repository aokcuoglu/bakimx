import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

/** `marker`ten başlayıp sıradaki üst düzey `export`a kadar olan gövde. */
function body(path: string, marker: string): string {
  const src = read(path)
  const start = src.indexOf(marker)
  expect(start).toBeGreaterThan(-1)
  const rest = src.slice(start + marker.length)
  const next = rest.search(/\nexport (async )?function /)
  return next === -1 ? rest : rest.slice(0, next)
}

const cases: [string, string, string][] = [
  ["src/lib/orders/create-service-order.ts", "export async function createServiceOrderForIntake(", "tx.serviceOrder.create("],
  ["src/app/(app)/appointments/actions.ts", "export async function createAppointmentAction(", "tx.appointment.create("],
  ["src/app/(app)/appointments/actions.ts", "export async function updateAppointmentStatusAction(", "tx.appointment.update("],
  ["src/app/(app)/appointments/actions.ts", "export async function convertAppointmentToWorkOrderAction(", "tx.vehicleIntakeForm.create("],
  ["src/app/(app)/quotes/actions.ts", "const order = await prisma.$transaction(async (tx) => {", "tx.vehicleIntakeForm.create("],
  ["src/app/(app)/orders/actions.ts", "export async function updateOrderStatusAction(", "tx.serviceOrder.updateMany("],
  ["src/app/(app)/orders/actions.ts", "export async function reopenDeliveredOrderAction(", "tx.serviceOrder.updateMany("],
  ["src/app/(app)/reminders/actions.ts", "export async function createAppointmentFromReminderAction(", "tx.appointment.create("],
  ["src/lib/external-procurement/service.ts", "export async function startExternalProcurement(", "tx.externalProcurementOrder.create("],
  ["src/app/api/catalog/bakimx/orders/route.ts", "export async function POST(", "tx.bakimxOrder.create("],
  ["src/app/api/branches/switch/route.ts", "export async function POST(", "activateWorkshopForUser("],
]

test("kapalı şube yazma kilidi: işlem içinde ilk yazmadan ÖNCE assertBranchOpenTx (#1192)", () => {
  for (const [path, marker, firstWrite] of cases) {
    const src = body(path, marker)
    const gate = src.indexOf("assertBranchOpenTx(")
    expect(gate, `${path} ${marker}`).toBeGreaterThan(-1)
    const write = src.indexOf(firstWrite)
    expect(write, `${path} ${firstWrite}`).toBeGreaterThan(-1)
    expect(gate, `${path} ${marker}`).toBeLessThan(write)
  }
})

test("oturum kapısı assertBranchOpen kullanır; hesap ve şube kilidi FOR UPDATE kalır (#1192)", () => {
  expect(read("src/lib/auth.ts")).toContain("assertBranchOpen(workshop)")
  // Yorumlar atılır: kilit ifadesi yalnız gerçek SQL'de aranır.
  const code = read("src/lib/billing/account-lock.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
  expect(code).toMatch(/WHERE id = \$\{accountId\} FOR UPDATE`/)
  expect(code).toMatch(/ORDER BY id FOR UPDATE`/)
  expect(code).not.toContain("NO KEY UPDATE")
})

test("yarış penceresinde BranchClosedError sunucu eylemi hatasına çevrilir (#1192)", () => {
  const targets: [string, string][] = [
    ["src/app/(app)/appointments/actions.ts", "export async function createAppointmentAction("],
    ["src/app/(app)/appointments/actions.ts", "export async function updateAppointmentStatusAction("],
    ["src/app/(app)/appointments/actions.ts", "export async function convertAppointmentToWorkOrderAction("],
    ["src/app/(app)/reminders/actions.ts", "export async function createAppointmentFromReminderAction("],
    ["src/app/(app)/orders/actions.ts", "export async function updateOrderStatusAction("],
    ["src/app/(app)/orders/actions.ts", "export async function reopenDeliveredOrderAction("],
  ]
  for (const [path, marker] of targets) {
    expect(body(path, marker), `${path} ${marker}`).toContain("instanceof BranchClosedError")
  }
})

test("projeksiyon, webhook ve süpürme kapalı şubede bilerek çalışmaya devam eder (#1192)", () => {
  const path = "src/lib/external-procurement/service.ts"
  expect(body(path, "export async function applyExternalProcurementProjection(")).not.toContain("assertBranchOpen")
  expect(body(path, "export async function sweepExternalProcurements(")).not.toContain("assertBranchOpen")
  // Kapalı şubenin açık BakımX depo siparişi admin tarafında ilerlemeye devam eder (#1200).
  expect(read("src/app/admin/catalog/orders/actions.ts")).not.toContain("assertBranchOpen")
})
