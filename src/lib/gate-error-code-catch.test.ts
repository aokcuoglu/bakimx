import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Kapı hata sınıfları `code` taşır; "kodsuz Error = kullanıcı mesajı" kuralıyla
// çalışan catch blokları bunları açıkça tanımalı, yoksa jenerik mesaja düşerler.
const root = join(import.meta.dir, "..")
const read = (rel: string) => readFileSync(join(root, rel), "utf8")

describe("code-aware catch blocks recognise gate errors", () => {
  test("acceptInvite tells Prisma errors apart by instanceof, so coded gate errors surface their message", () => {
    const src = read("app/invite/[token]/actions.ts")
    expect(src).toContain("err instanceof Prisma.PrismaClientKnownRequestError")
    expect(src).toContain("err instanceof Error && !isPrismaError")
    expect(src).not.toMatch(/as \{ code\?: string \}/)
  })

  test("team toErr tells Prisma errors apart by instanceof, not by a code field", () => {
    const src = read("app/(app)/settings/team/errors.ts")
    expect(src).toContain("instanceof Prisma.PrismaClientKnownRequestError")
    expect(src).not.toMatch(/as \{ code\?: string \}/)
  })
})
