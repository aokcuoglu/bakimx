import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BRANCH_CLOSED_DIGEST } from "@/lib/branches/branch-open"
import { isBranchClosedDigestError, mergePreviewFailureState, PREVIEW_FAILED_MESSAGE } from "./merge-preview-state"

test("kapalı şube digest'i yönlendirme durumuna döner (#1309)", () => {
  const err = Object.assign(new Error("x"), { digest: BRANCH_CLOSED_DIGEST })
  expect(mergePreviewFailureState(err)).toEqual({ status: "redirecting" })
})

test("diğer hatalar sabit mesajlı yeniden denenebilir hata olur", () => {
  const expected = { status: "error", error: PREVIEW_FAILED_MESSAGE }
  expect(mergePreviewFailureState(new Error("boom"))).toEqual(expected)
  expect(mergePreviewFailureState("boom")).toEqual(expected)
  expect(mergePreviewFailureState(null)).toEqual(expected)
})

test("merge-preview.tsx yönlendirmede spinner'da kalmaz (#1309)", () => {
  const src = readFileSync(join(import.meta.dir, "../../components/customers/merge-preview.tsx"), "utf8")
  expect(src).not.toMatch(/recoverFromBranchClosed\(\)\s*\n\s*return/)
  expect(src).toContain("useStalledRecovery(recoverFromBranchClosed, redirecting)")
  expect(src).toContain("mergePreviewFailureState(")
  // Elle çıkış bağlantısı paylaşılan durum bileşeninde (#1231).
  expect(src).toContain('from "@/components/branches/branch-closed-redirect-status"')
  const status = readFileSync(join(import.meta.dir, "../../components/branches/branch-closed-redirect-status.tsx"), "utf8")
  expect(status).toContain('href="/"')
  expect(status).toContain("Ana sayfaya git")
})

test("isBranchClosedDigestError yalnız kapalı şube digest'li Error'u tanır (#1345)", () => {
  expect(isBranchClosedDigestError(Object.assign(new Error("x"), { digest: BRANCH_CLOSED_DIGEST }))).toBe(true)
  expect(isBranchClosedDigestError(Object.assign(new Error("x"), { digest: "OTHER" }))).toBe(false)
  expect(isBranchClosedDigestError(new Error(BRANCH_CLOSED_DIGEST))).toBe(false)
  expect(isBranchClosedDigestError({ digest: BRANCH_CLOSED_DIGEST })).toBe(false)
  expect(isBranchClosedDigestError(null)).toBe(false)
})
