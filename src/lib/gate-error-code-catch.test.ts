import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Kapı hata sınıfları `code` taşır; "kodsuz Error = kullanıcı mesajı" kuralıyla
// çalışan catch blokları bunları açıkça tanımalı, yoksa jenerik mesaja düşerler.
const root = join(import.meta.dir, "..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8")

describe("code-aware catch blocks recognise gate errors", () => {
  test("acceptInvite surfaces SeatLimitError before the code check", () => {
    const src = read("app/invite/[token]/actions.ts")
    const seat = src.indexOf("err instanceof SeatLimitError")
    const codeCheck = src.indexOf("(err as { code?: string })")
    expect(seat).toBeGreaterThan(-1)
    expect(seat).toBeLessThan(codeCheck)
  })

  test("team toErr recognises every gate error before the code check", () => {
    const src = read("app/(app)/settings/team/actions.ts")
    const codeCheck = src.indexOf("(e as { code?: string })")
    for (const name of ["SeatLimitError", "PlanWriteLockedError", "PasswordChangeRequiredError", "InternalWorkshopAccessError"]) {
      const at = src.indexOf(`e instanceof ${name}`)
      expect(at).toBeGreaterThan(-1)
      expect(at).toBeLessThan(codeCheck)
    }
  })
})
