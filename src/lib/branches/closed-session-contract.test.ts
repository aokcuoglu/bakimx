import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("(app) layout kapalı şubeyi plan kilidinden ÖNCE çözer (#1210)", () => {
  const src = read("src/app/(app)/layout.tsx")
  expect(src).toContain("closedAt: true")
  const plan = src.indexOf("planClosedSessionRecovery(")
  expect(plan).toBeGreaterThan(-1)
  expect(plan).toBeLessThan(src.indexOf("isPlanExpiredLock(plan.lockReason)"))
  expect(src).toContain("BranchClosedNotice")
})

test("hata sınırı kapalı şubeyi digest'ten tanır ve tam yükleme ile kurtarır (#1210)", () => {
  const src = read("src/app/(app)/error.tsx")
  expect(src).toContain("BRANCH_CLOSED_DIGEST")
  expect(src).toContain("window.location.replace")
})

test("giriş formu kapalı şube bildirimini bilir (#1210)", () => {
  expect(read("src/components/auth/login-form.tsx")).toContain("branch_closed:")
})

test("saf kurtarma kuralı veritabanına bağlanmaz (#1210)", () => {
  expect(read("src/lib/branches/closed-session.ts")).not.toContain("@/lib/db")
})
