import { test, expect } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const source = readFileSync(path.join(__dirname, "merge-duplicate-customers.ts"), "utf8")

test("betik birleştirmeyi lib/customers/merge.ts üzerinden yapar", () => {
  expect(source).toContain('from "@/lib/customers/merge"')
  expect(source).toContain("mergeCustomers(")
  expect(source).toContain("getCustomerMergePreview(")
})

test("betik kendi model listesini / yazma mantığını taşımaz", () => {
  expect(source).not.toMatch(/BACKFILL_FIELDS/)
  expect(source).not.toMatch(/\.updateMany\(/)
  expect(source).not.toMatch(/auditLog\.create/)
  expect(source).not.toMatch(/customer\.deleteMany/)
})

test("dry-run mergeCustomers çağrısından önce döner", () => {
  expect(source.indexOf("if (!apply)")).toBeLessThan(source.indexOf("await mergeCustomers("))
})
