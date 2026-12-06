import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  BRANCH_STATUS_FILTER_OPTIONS,
  BRANCH_STATUS_LABELS,
  branchStatusOf,
  closedBranchTag,
  formatBranchCounts,
} from "./branch-status"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("etiket haritası ve durum çözümü (#1216)", () => {
  expect(BRANCH_STATUS_LABELS).toEqual({ open: "Açık", closed: "Kapalı", account: "Ana şube" })
  expect(branchStatusOf({ closedAt: null })).toBe("open")
  expect(branchStatusOf({ closedAt: new Date() })).toBe("closed")
  expect(branchStatusOf({ closedAt: "2026-12-01T00:00:00Z" })).toBe("closed")
})

test("süzgeç seçenekleri haritadan gelir", () => {
  expect(BRANCH_STATUS_FILTER_OPTIONS).toEqual([
    { value: "", label: "Tümü" },
    { value: "open", label: "Açık" },
    { value: "closed", label: "Kapalı" },
  ])
})

test("sayaç ve CLI etiketi", () => {
  expect(formatBranchCounts({ open: 3, closed: 1 })).toBe("3 açık · 1 kapalı")
  expect(closedBranchTag("2026-12-01")).toBe("[KAPALI 2026-12-01]")
})

test("çağrı yerleri durum metnini elle yazmaz", () => {
  for (const path of [
    "src/app/admin/workshop-branches.tsx",
    "src/app/admin/admin-workshops.tsx",
    "src/app/admin/workshops/[id]/page.tsx",
  ]) {
    const src = read(path)
    for (const text of [">Kapalı<", ">Açık<", ">Ana şube<"]) expect(src).not.toContain(text)
  }
  expect(read("scripts/workshop-admin.ts")).not.toContain("[KAPALI")
})
