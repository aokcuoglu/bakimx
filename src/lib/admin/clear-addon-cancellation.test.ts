import { expect, test } from "bun:test"
import { Prisma } from "@prisma/client"
import { CLEAR_CANCELLATION_PENDING_PAYMENT_ERROR, clearAddonCancellationTx } from "./clear-addon-cancellation"

const NOW = new Date("2026-11-20T09:00:00.000Z")
const entry = (key: string, effectiveAt: string, quantity = 1) => ({
  key,
  quantity,
  effectiveAt,
  requestedAt: "2026-11-01T09:00:00.000Z",
  requestedByUserId: "user-1",
})

type FakeOpts = { cancellations: unknown; pendingOrders?: number; paidAddons?: string[]; addons?: string[] }

function fakeTx(o: FakeOpts) {
  const calls: string[] = []
  const updates: unknown[] = []
  const audits: { data: Record<string, unknown> }[] = []
  const tx = {
    $queryRaw: async () => {
      calls.push("lock")
      return []
    },
    workshop: {
      findFirst: async () => ({ id: "w-branch", organizationId: "org-1" }),
      findMany: async () => [
        { id: "w-branch", createdAt: new Date("2026-02-01") },
        { id: "w-acct", createdAt: new Date("2026-01-01") },
      ],
      findUnique: async () => {
        calls.push("read")
        return {
          addonCancellations: o.cancellations,
          currentPeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
          paidAddons: o.paidAddons ?? ["vinLookup"],
          addons: o.addons ?? ["vinLookup", "partsCatalog"],
          extraBranchSlots: 0,
          paidBranchSlots: 0,
        }
      },
      update: async (args: unknown) => {
        calls.push("update")
        updates.push(args)
      },
    },
    billingOrder: {
      count: async () => {
        calls.push("count")
        return o.pendingOrders ?? 0
      },
    },
    auditLog: {
      create: async (args: { data: Record<string, unknown> }) => {
        calls.push("audit")
        audits.push(args)
      },
    },
  }
  return { tx: tx as unknown as Prisma.TransactionClient, calls, updates, audits }
}

const run = (tx: Prisma.TransactionClient, source: "admin" | "cli" = "admin", key = "vinLookup") =>
  clearAddonCancellationTx(tx, { workshopId: "w-branch", key, actorUserId: source === "cli" ? null : "admin-1", source, now: NOW })

test("hesap kilidi okumadan, bekleyen ödeme sayımı yazımdan önce gelir; şube hesaba çözülür", async () => {
  const f = fakeTx({ cancellations: [entry("vinLookup", "2026-12-01T00:00:00.000Z")] })
  const r = await run(f.tx)
  expect(r.ok).toBe(true)
  if (r.ok) {
    expect(r.accountWorkshopId).toBe("w-acct")
    expect(r.row.state).toBe("scheduled")
  }
  expect(f.calls).toEqual(["lock", "read", "count", "update", "audit"])
})

test("bekleyen ödeme varken reddeder ve hiçbir şey yazmaz", async () => {
  const f = fakeTx({ cancellations: [entry("vinLookup", "2026-12-01T00:00:00.000Z")], pendingOrders: 1 })
  const r = await run(f.tx)
  expect(r).toEqual({ ok: false, error: CLEAR_CANCELLATION_PENDING_PAYMENT_ERROR })
  expect(f.updates).toHaveLength(0)
  expect(f.audits).toHaveLength(0)
})

test("girdi yoksa reddeder", async () => {
  const f = fakeTx({ cancellations: [] })
  const r = await run(f.tx)
  expect(r.ok).toBe(false)
  expect(f.updates).toHaveLength(0)
})

test("son girdi kalkınca sütun Prisma.DbNull olur; başkası kalırsa liste kalır", async () => {
  const last = fakeTx({ cancellations: [entry("vinLookup", "2026-12-01T00:00:00.000Z")] })
  await run(last.tx)
  expect((last.updates[0] as { data: { addonCancellations: unknown } }).data.addonCancellations).toBe(Prisma.DbNull)

  const two = fakeTx({
    cancellations: [entry("vinLookup", "2026-12-01T00:00:00.000Z"), entry("multiBranch", "2026-12-01T00:00:00.000Z", 2)],
  })
  await run(two.tx)
  const kept = (two.updates[0] as { data: { addonCancellations: { key: string }[] } }).data.addonCancellations
  expect(kept.map((e) => e.key)).toEqual(["multiBranch"])
})

test("denetim kaydı kaynak ve durumu taşır (admin: kullanıcı, CLI: null + source)", async () => {
  const admin = fakeTx({ cancellations: [entry("vinLookup", "2026-11-10T00:00:00.000Z")] })
  await run(admin.tx, "admin")
  const a = admin.audits[0].data
  expect(a.action).toBe("admin_addon_cancellation_cleared")
  expect(a.actorUserId).toBe("admin-1")
  expect(a.workshopId).toBe("w-acct")
  const am = JSON.parse(a.metadataJson as string)
  expect(am).toMatchObject({ key: "vinLookup", state: "due", due: true, targetWorkshopId: "w-branch" })
  expect(am.source).toBeUndefined()

  const cli = fakeTx({ cancellations: [entry("vinLookup", "2026-12-01T00:00:00.000Z")] })
  await run(cli.tx, "cli")
  expect(cli.audits[0].data.actorUserId).toBeNull()
  expect(JSON.parse(cli.audits[0].data.metadataJson as string).source).toBe("cli")
})

test("anlamsız (moot) satır da kaldırılır ve durum moot döner", async () => {
  const f = fakeTx({ cancellations: [entry("vinLookup", "2026-12-01T00:00:00.000Z")], paidAddons: [], addons: [] })
  const r = await run(f.tx)
  expect(r.ok && r.row.state).toBe("moot")
  expect(f.updates).toHaveLength(1)
})
