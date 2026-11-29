import { describe, expect, test } from "bun:test"
import type { Prisma } from "@prisma/client"
import { branchHealSucceeded, healLapsedBranchTx } from "./branch-plan-heal"
import { BRANCH_INHERITED_PLAN_FIELDS } from "./branch-plan-sync"

const past = new Date(Date.now() - 5 * 86_400_000)
const future = new Date(Date.now() + 20 * 86_400_000)

const accountRow = {
  organizationId: "org1",
  kind: "customer",
  planTier: "pro",
  subscriptionStatus: "active",
  billingCycle: "yearly",
  currentPeriodEnd: future,
  trialStartedAt: null,
  trialEndsAt: null,
  approvalStatus: "approved",
  liteFreeGrantedAt: null,
}
const branchRow = { ...accountRow, billingCycle: "monthly", currentPeriodEnd: past }

type Row = Record<string, unknown>

function fakeTx(rows: Record<string, Row>, customers = [
  { id: "br", createdAt: new Date("2026-02-01") },
  { id: "acc", createdAt: new Date("2026-01-01") },
]) {
  const log: string[] = []
  const selects: unknown[] = []
  const updates: { where: unknown; data: Row }[] = []
  const audits: { data: Row }[] = []
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const v = values[0]
      log.push(`lock:${typeof v === "object" && v !== null && "values" in v ? (v as { values: unknown[] }).values.join(",") : v}`)
      return []
    },
    workshop: {
      findUnique: async ({ where, select }: { where: { id: string }; select: unknown }) => {
        log.push(`read:${where.id}`)
        selects.push(select)
        return rows[where.id] ?? null
      },
      findMany: async () => customers,
      updateMany: async (args: { where: unknown; data: Row }) => {
        log.push("update")
        updates.push(args)
        return { count: 1 }
      },
    },
    auditLog: {
      create: async (args: { data: Row }) => {
        log.push("audit")
        audits.push(args)
        return {}
      },
    },
  } as unknown as Prisma.TransactionClient
  return { tx, log, selects, updates, audits }
}

const opts = { actorUserId: "u1", source: "app_layout" as const }

describe("healLapsedBranchTx", () => {
  test("hesap sonra şube kilitlenir, kilitlerden SONRA yeniden okunur", async () => {
    const { tx, log } = fakeTx({ br: branchRow, acc: accountRow })
    await healLapsedBranchTx(tx, "br", opts)
    const lockAccount = log.indexOf("lock:acc")
    const lockBranch = log.indexOf("lock:br")
    expect(lockAccount).toBeGreaterThan(-1)
    expect(lockBranch).toBeGreaterThan(lockAccount)
    expect(log.indexOf("read:br", lockBranch)).toBeGreaterThan(lockBranch)
    expect(log.indexOf("read:acc", lockBranch)).toBeGreaterThan(lockBranch)
  })

  test("yazım id + organizationId + kind ile sınırlı; yalnız altı alan", async () => {
    const { tx, updates, selects } = fakeTx({ br: branchRow, acc: accountRow })
    const res = await healLapsedBranchTx(tx, "br", opts)
    expect(res).toEqual({ healed: true, accountWorkshopId: "acc", changed: ["billingCycle", "currentPeriodEnd"] })
    expect(updates).toHaveLength(1)
    expect(updates[0].where).toEqual({ id: "br", organizationId: "org1", kind: "customer" })
    expect(Object.keys(updates[0].data).sort()).toEqual([...BRANCH_INHERITED_PLAN_FIELDS].sort())
    // Sözleşme: okunan alanlar devralınan alanları kapsar.
    const planSelect = selects.find((s) => s && (s as Row).planTier) as Row
    for (const f of BRANCH_INHERITED_PLAN_FIELDS) expect(planSelect[f]).toBe(true)
  })

  test("audit yalnız değişen alanları ve kaynağı yazar", async () => {
    const { tx, audits } = fakeTx({ br: branchRow, acc: accountRow })
    await healLapsedBranchTx(tx, "br", opts)
    expect(audits).toHaveLength(1)
    const d = audits[0].data
    expect(d).toMatchObject({
      workshopId: "br",
      actorUserId: "u1",
      entityType: "Workshop",
      entityId: "br",
      action: "branch_plan_healed",
    })
    const meta = JSON.parse(d.metadataJson as string) as { accountWorkshopId: string; source: string; before: Row; after: Row }
    expect(meta.accountWorkshopId).toBe("acc")
    expect(meta.source).toBe("app_layout")
    expect(Object.keys(meta.before).sort()).toEqual(["billingCycle", "currentPeriodEnd"])
    expect(meta.after.billingCycle).toBe("yearly")
  })

  test("idempotent: onarılmış şubede ikinci çağrı yazmaz ve audit düşmez", async () => {
    const healed = { ...branchRow, billingCycle: "yearly", currentPeriodEnd: future }
    const { tx, updates, audits } = fakeTx({ br: healed, acc: accountRow })
    expect(await healLapsedBranchTx(tx, "br", opts)).toEqual({ healed: false, reason: "not_lapsed" })
    expect(updates).toHaveLength(0)
    expect(audits).toHaveLength(0)
  })

  test("hesap bitmişse yazmaz", async () => {
    const { tx, updates, audits } = fakeTx({ br: branchRow, acc: { ...accountRow, currentPeriodEnd: past } })
    expect(await healLapsedBranchTx(tx, "br", opts)).toEqual({ healed: false, reason: "account_locked" })
    expect(updates).toHaveLength(0)
    expect(audits).toHaveLength(0)
  })

  test("kuruluşsuz atölye, müşteri olmayan atölye ve hesap atölyesi atlanır", async () => {
    const a = fakeTx({ br: { ...branchRow, organizationId: null }, acc: accountRow })
    expect(await healLapsedBranchTx(a.tx, "br", opts)).toEqual({ healed: false, reason: "no_organization" })
    const b = fakeTx({ br: { ...branchRow, kind: "internal" }, acc: accountRow })
    expect(await healLapsedBranchTx(b.tx, "br", opts)).toEqual({ healed: false, reason: "not_customer" })
    const c = fakeTx({ br: branchRow, acc: accountRow })
    expect(await healLapsedBranchTx(c.tx, "acc", opts)).toEqual({ healed: false, reason: "account_workshop" })
    for (const x of [a, b, c]) expect(x.updates).toHaveLength(0)
  })

  test("hesap farklı kuruluştaysa (kilit altında) yazmaz", async () => {
    const { tx, updates } = fakeTx({ br: branchRow, acc: { ...accountRow, organizationId: "org2" } })
    expect(await healLapsedBranchTx(tx, "br", opts).then((r) => r.healed)).toBe(false)
    expect(updates).toHaveLength(0)
  })
})

describe("branchHealSucceeded", () => {
  test("onarıldı → başarı", () => {
    expect(branchHealSucceeded({ healed: true, accountWorkshopId: "acc", changed: ["currentPeriodEnd"] })).toBe(true)
  })

  test("eşzamanlı istek zaten onardı (not_lapsed) → başarı, çağıran 409/çıkışa düşmez", () => {
    expect(branchHealSucceeded({ healed: false, reason: "not_lapsed" })).toBe(true)
  })

  test("gerçek atlama sebepleri → başarısız", () => {
    for (const reason of ["account_locked", "still_locked", "account_missing", "account_workshop", "no_organization", "not_customer", "write_missed"] as const) {
      expect(branchHealSucceeded({ healed: false, reason })).toBe(false)
    }
  })
})
