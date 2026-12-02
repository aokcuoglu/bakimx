import { describe, expect, test } from "bun:test"
import type { Prisma } from "@prisma/client"
import { apiErrorResponse } from "@/lib/api-errors"
import {
  assertBranchOpen,
  assertBranchOpenTx,
  BRANCH_CLOSED_DIGEST,
  BRANCH_CLOSED_SESSION_MESSAGE,
  BRANCH_CLOSED_WRITE_MESSAGE,
  BranchClosedError,
} from "./branch-open"

function fakeTx(rows: { closedAt: Date | null }[]) {
  const calls: string[] = []
  const tx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      calls.push(strings.join("?"))
      return rows
    },
  } as unknown as Prisma.TransactionClient
  return { tx, calls }
}

describe("assertBranchOpen (#1192)", () => {
  test("açık şubede geçer", () => {
    expect(() => assertBranchOpen({ closedAt: null })).not.toThrow()
  })
  test("kapalı şubede BranchClosedError fırlatır", () => {
    expect(() => assertBranchOpen({ closedAt: new Date() })).toThrow(BranchClosedError)
  })
})

describe("assertBranchOpenTx (#1192)", () => {
  test("açık şubede geçer ve FOR KEY SHARE ile okur", async () => {
    const { tx, calls } = fakeTx([{ closedAt: null }])
    await assertBranchOpenTx(tx, "w1")
    expect(calls[0]).toContain("FOR KEY SHARE")
  })
  test("kapalı şubede fırlatır", async () => {
    const { tx } = fakeTx([{ closedAt: new Date() }])
    await expect(assertBranchOpenTx(tx, "w1")).rejects.toBeInstanceOf(BranchClosedError)
  })
  test("satır yoksa fırlatır", async () => {
    const { tx } = fakeTx([])
    await expect(assertBranchOpenTx(tx, "w1")).rejects.toBeInstanceOf(BranchClosedError)
  })
})

describe("apiErrorResponse (#1192)", () => {
  test("BranchClosedError 403 + branch_closed döner", async () => {
    const res = apiErrorResponse(new BranchClosedError())
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: BRANCH_CLOSED_WRITE_MESSAGE, code: "branch_closed" })
  })
  test("bayat oturum iletisi 403 gövdesine aynen taşınır (#1282)", async () => {
    const res = apiErrorResponse(new BranchClosedError(BRANCH_CLOSED_SESSION_MESSAGE))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: BRANCH_CLOSED_SESSION_MESSAGE, code: "branch_closed" })
  })
})

describe("BranchClosedError digest (#1210)", () => {
  test("üretimde de korunan özel digest taşır; kod değişmez", () => {
    const error = new BranchClosedError()
    expect(error.digest).toBe(BRANCH_CLOSED_DIGEST)
    expect(error.code).toBe("branch_closed")
  })
})
