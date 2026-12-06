import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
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

/**
 * Çağrı yeri kapısı (#1484): rol/aktiflik değiştiren dört action temizliği
 * `writeMemberTx`ten ÖNCE çağırmalı (onayla aynı kilit sırası: satır sil →
 * kullanıcı yaz). Çağrıyı silen biri bu testi kırar. Kör nokta: kaynak taraması,
 * davranış değil.
 */
describe("temizlik çağrı yerleri (#1484)", () => {
  const SITES = [
    { file: "src/app/(app)/settings/team/actions.ts", fn: "updateMemberRoleAction", write: "writeMemberTx(tx," },
    { file: "src/app/(app)/settings/team/actions.ts", fn: "setMemberActiveAction", write: "writeMemberTx(tx," },
    { file: "src/app/admin/actions.ts", fn: "updateWorkshopUserRole", write: "writeMemberTx(tx," },
    { file: "src/app/admin/actions.ts", fn: "setWorkshopUserActive", write: "writeMemberTx(tx," },
  ]

  for (const { file, fn, write } of SITES) {
    test(`${fn} temizliği kullanıcı yazımından önce çağırır`, () => {
      const src = readFileSync(join(process.cwd(), file), "utf8")
      const start = src.indexOf(`export async function ${fn}(`)
      expect(start).toBeGreaterThan(-1)
      const next = src.indexOf("\nexport ", start + 1)
      const body = src.slice(start, next === -1 ? undefined : next)
      const drop = body.indexOf("dropForeignPendingEmailVerification(tx,")
      const update = body.indexOf(write)
      expect(drop).toBeGreaterThan(-1)
      expect(update).toBeGreaterThan(-1)
      expect(drop).toBeLessThan(update)
    })
  }
})
