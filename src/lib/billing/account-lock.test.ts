import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Prisma } from "@prisma/client"
import { lockAccountOfWorkshopTx, lockAccountThenBranchesTx } from "./account-lock"

type Call = { sql: string; values: unknown[] }

function fakeTx(organizationId: string | null = "org", accountId = "acc") {
  const calls: Call[] = []
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      calls.push({ sql: strings.join("?"), values })
      return []
    },
    workshop: {
      findUnique: async () => (organizationId ? { organizationId } : { organizationId: null }),
      findMany: async () => (organizationId ? [{ id: accountId, createdAt: new Date("2026-01-01") }, { id: "br", createdAt: new Date("2026-02-01") }] : []),
    },
  } as unknown as Prisma.TransactionClient
  return { tx, calls }
}

describe("lockAccountThenBranchesTx", () => {
  test("önce hesap satırı, tek id", async () => {
    const { tx, calls } = fakeTx()
    await lockAccountThenBranchesTx(tx, "acc", ["z", "b"])
    expect(calls[0].sql).toContain("WHERE id = ?")
    expect(calls[0].sql).toContain("FOR UPDATE")
    expect(calls[0].values).toEqual(["acc"])
  })

  test("şubeler sıralı, tekrarsız ve hesapsız ikinci sorguda", async () => {
    const { tx, calls } = fakeTx()
    await lockAccountThenBranchesTx(tx, "acc", ["z", "acc", "b", "z"])
    expect(calls).toHaveLength(2)
    expect(calls[1].sql).toContain("ORDER BY id FOR UPDATE")
    const arg = calls[1].values[0] as { values: string[] }
    expect(arg.values).toEqual(["b", "z"])
  })

  test("boş ya da yalnız hesap listesinde ikinci sorgu yok", async () => {
    const a = fakeTx()
    await lockAccountThenBranchesTx(a.tx, "acc")
    await lockAccountThenBranchesTx(a.tx, "acc", ["acc"])
    expect(a.calls).toHaveLength(2)
  })
})

describe("lockAccountOfWorkshopTx", () => {
  test("şubede önce hesap, sonra şube; hesap id döner", async () => {
    const { tx, calls } = fakeTx()
    const id = await lockAccountOfWorkshopTx(tx, "br")
    expect(id).toBe("acc")
    expect(calls[0].values).toEqual(["acc"])
    expect((calls[1].values[0] as { values: string[] }).values).toEqual(["br"])
  })

  test("hesap atölyesinde tek sorgu", async () => {
    const { tx, calls } = fakeTx()
    expect(await lockAccountOfWorkshopTx(tx, "acc")).toBe("acc")
    expect(calls).toHaveLength(1)
  })

  test("örgütsüz atölye kendini kilitler", async () => {
    const { tx, calls } = fakeTx(null)
    expect(await lockAccountOfWorkshopTx(tx, "solo")).toBe("solo")
    expect(calls).toHaveLength(1)
    expect(calls[0].values).toEqual(["solo"])
  })
})

describe("kaynak sözleşmesi (#1127)", () => {
  const root = join(import.meta.dir, "../../..")
  const files = [
    "src/lib/billing/activate.ts",
    "src/lib/billing/activate-addon.ts",
    "src/lib/admin/apply-addons.ts",
    "src/lib/billing/branch-plan-heal.ts",
    "src/app/admin/actions.ts",
    "scripts/workshop-admin.ts",
    "src/lib/billing/apply-addon-cancellations.ts",
    "src/app/(app)/billing/addon-actions.ts",
  ]
  for (const f of files) {
    test(`${f} Workshop kilidini yardımcıdan alır`, () => {
      const src = readFileSync(join(root, f), "utf8")
      expect(src).not.toMatch(/FROM "Workshop"[^`]*FOR UPDATE/)
      expect(src).toContain("lockAccount")
    })
  }

  test("activate.ts paket siparişinde önce hesabı çözüp kilitler", () => {
    const src = readFileSync(join(root, "src/lib/billing/activate.ts"), "utf8")
    expect(src).toContain("lockAccountOfWorkshopTx(tx, order.workshopId)")
  })
})
