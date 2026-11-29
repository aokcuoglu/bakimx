import { describe, expect, test } from "bun:test"
import type { Prisma } from "@prisma/client"
import { ensureWorkshopOrganizationTx } from "./branch-organization"

type Update = { where: unknown; data: Record<string, unknown> }

function fakeTx(opts: { fast: { organizationId: string | null } | null; locked?: string | null }) {
  const calls: string[] = []
  const updates: Update[] = []
  const tx = {
    workshop: {
      findUnique: async () => {
        calls.push("findUnique")
        return opts.fast
      },
      update: async (args: Update) => {
        calls.push("update")
        updates.push(args)
        return {}
      },
    },
    $queryRaw: async (strings: TemplateStringsArray) => {
      calls.push(`lock:${strings.join("?")}`)
      return [{ organizationId: opts.locked ?? null }]
    },
    organization: {
      create: async () => {
        calls.push("create")
        return { id: "org_new" }
      },
    },
  } as unknown as Prisma.TransactionClient
  return { tx, calls, updates }
}

describe("ensureWorkshopOrganizationTx (#1095)", () => {
  test("kuruluş zaten varsa kilitsiz döner, hiçbir şey yazmaz", async () => {
    const { tx, calls } = fakeTx({ fast: { organizationId: "org_1" } })
    expect(await ensureWorkshopOrganizationTx(tx, "ws_1", "Atölye")).toBe("org_1")
    expect(calls).toEqual(["findUnique"])
  })

  test("kilit sonrası da boşsa kuruluş oluşturulup atölyeye bağlanır", async () => {
    const { tx, calls, updates } = fakeTx({ fast: { organizationId: null }, locked: null })
    expect(await ensureWorkshopOrganizationTx(tx, "ws_1", "Atölye")).toBe("org_new")
    expect(calls).toHaveLength(4)
    expect(calls[0]).toBe("findUnique")
    expect(calls[1]).toContain("FOR UPDATE")
    expect(calls[1]).toContain('"organizationId"')
    expect(calls.slice(2)).toEqual(["create", "update"])
    expect(updates[0].where).toEqual({ id: "ws_1" })
    expect(updates[0].data).toEqual({ organizationId: "org_new" })
  })

  test("kilitli yeniden okumada başka istek bağladıysa onu döner (birleşme)", async () => {
    const { tx, calls } = fakeTx({ fast: { organizationId: null }, locked: "org_other" })
    expect(await ensureWorkshopOrganizationTx(tx, "ws_1", "Atölye")).toBe("org_other")
    expect(calls).not.toContain("create")
    expect(calls).not.toContain("update")
  })

  test("atölye yoksa hata fırlatır", async () => {
    const { tx, calls } = fakeTx({ fast: null })
    await expect(ensureWorkshopOrganizationTx(tx, "ws_x", "Atölye")).rejects.toThrow("WORKSHOP_MISSING")
    expect(calls).toEqual(["findUnique"])
  })
})
