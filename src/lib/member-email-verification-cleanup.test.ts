import { describe, expect, test } from "bun:test"
import { dropForeignPendingEmailVerification } from "./member-email-verification-cleanup"

describe("dropForeignPendingEmailVerification (#1484)", () => {
  test("yalnız hedefin, kendi başlatmadığı satırlarını siler", async () => {
    const calls: unknown[] = []
    await dropForeignPendingEmailVerification(
      {
        memberEmailVerification: {
          async deleteMany(args) {
            calls.push(args)
            return { count: 1 }
          },
        },
      },
      "u1"
    )
    expect(calls).toEqual([{ where: { userId: "u1", selfInitiated: false } }])
  })
})
