import { describe, expect, test } from "bun:test"
import type { Prisma } from "@prisma/client"
import {
  BRANCH_INHERITED_PLAN_FIELDS,
  syncBranchPlanFromAccountTx,
  syncBranchPlanIfAccountTx,
} from "./branch-plan-sync"

const account = {
  organizationId: "org1",
  planTier: "pro",
  subscriptionStatus: "active",
  billingCycle: "yearly",
  currentPeriodEnd: new Date("2027-01-01"),
  trialStartedAt: null,
  trialEndsAt: null,
}

function fakeTx(rows: Record<string, unknown>, customers: { id: string; createdAt: Date }[] = []) {
  const calls: { where: unknown; data: Record<string, unknown> }[] = []
  const tx = {
    workshop: {
      findUnique: async ({ where }: { where: { id: string } }) => rows[where.id] ?? null,
      findMany: async () => customers,
      updateMany: async (args: { where: unknown; data: Record<string, unknown> }) => {
        calls.push(args)
        return { count: 2 }
      },
    },
  } as unknown as Prisma.TransactionClient
  return { tx, calls }
}

describe("syncBranchPlanFromAccountTx", () => {
  test("yalnız devralınan alanları, hesap atölyesi hariç şubelere yazar", async () => {
    const { tx, calls } = fakeTx({ acc: account })
    expect(await syncBranchPlanFromAccountTx(tx, "acc")).toBe(2)
    expect(calls).toHaveLength(1)
    expect(calls[0].where).toEqual({ organizationId: "org1", kind: "customer", id: { not: "acc" } })
    expect(Object.keys(calls[0].data).sort()).toEqual([...BRANCH_INHERITED_PLAN_FIELDS].sort())
  })

  test("koltuk, ek özellik, onay ve Lite hakkı devralınmaz", () => {
    for (const f of ["extraSeats", "addons", "approvalStatus", "liteFreeGrantedAt", "paidAddons"]) {
      expect((BRANCH_INHERITED_PLAN_FIELDS as readonly string[]).includes(f)).toBe(false)
    }
  })

  test("kuruluşsuz atölyede no-op", async () => {
    const { tx, calls } = fakeTx({ solo: { ...account, organizationId: null } })
    expect(await syncBranchPlanFromAccountTx(tx, "solo")).toBe(0)
    expect(calls).toHaveLength(0)
  })
})

describe("syncBranchPlanIfAccountTx", () => {
  const customers = [
    { id: "br", createdAt: new Date("2026-02-01") },
    { id: "acc", createdAt: new Date("2026-01-01") },
  ]

  test("hesap atölyesi için yayar", async () => {
    const { tx, calls } = fakeTx({ acc: account }, customers)
    expect(await syncBranchPlanIfAccountTx(tx, "acc")).toBe(2)
    expect(calls).toHaveLength(1)
  })

  test("şube için hiçbir şey yazmaz", async () => {
    const { tx, calls } = fakeTx({ br: account, acc: account }, customers)
    expect(await syncBranchPlanIfAccountTx(tx, "br")).toBe(0)
    expect(calls).toHaveLength(0)
  })
})
