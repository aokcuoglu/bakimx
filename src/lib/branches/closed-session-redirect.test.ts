import { expect, test } from "bun:test"
import { BranchClosedError } from "./branch-open"
import { redirectClosedBranchToRecovery } from "./closed-session-redirect"

function thrown(fn: () => unknown): unknown {
  try {
    fn()
  } catch (err) {
    return err
  }
  throw new Error("fırlatmadı")
}

test("BranchClosedError layout kurtarmasına (/) yönlendirir (#1231)", () => {
  const err = thrown(() => redirectClosedBranchToRecovery(new BranchClosedError()))
  const digest = (err as { digest?: unknown }).digest
  expect(typeof digest).toBe("string")
  expect((digest as string).startsWith("NEXT_REDIRECT")).toBe(true)
  expect((digest as string).split(";")).toContain("/")
})

test("diğer hatalar olduğu gibi yeniden fırlatılır (#1231)", () => {
  const plain = new Error("başka")
  expect(thrown(() => redirectClosedBranchToRecovery(plain))).toBe(plain)
  const redirectSignal = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" })
  expect(thrown(() => redirectClosedBranchToRecovery(redirectSignal))).toBe(redirectSignal)
  const nonError = { reason: "x" }
  expect(thrown(() => redirectClosedBranchToRecovery(nonError))).toBe(nonError)
})
