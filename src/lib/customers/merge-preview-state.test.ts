import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BRANCH_CLOSED_DIGEST } from "@/lib/branches/branch-open"
import { mergePreviewFailureState, PREVIEW_FAILED_MESSAGE } from "./merge-preview-state"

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
  expect(src).toContain('href="/"')
  expect(src).toContain("Ana sayfaya git")
})
