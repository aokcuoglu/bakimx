import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BRANCH_EXPORT_META } from "@/lib/branches/branch-export"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("dışa aktarma route'u kapatma action'ıyla aynı kapıyı taşır (#1201)", () => {
  const src = read("src/app/api/branches/[id]/export/route.ts")
  const tryAt = src.indexOf("try {")
  expect(tryAt).toBeGreaterThan(-1)
  expect(src.indexOf('requireWritableWorkshop("settings.manage")')).toBeGreaterThan(tryAt)
  expect(src).toContain("impersonatorAdminId")
  expect(src).toContain('"owner"')
  expect(src).toContain("await params")
  expect(src).toContain("resolveBranchExportTarget(")
  expect(src).toContain('action: "branch_data_exported"')
  expect(src).toContain('"Cache-Control": "no-store"')
  expect(src).not.toMatch(/import \{[^}]*requireAuth[^}]*\} from "@\/lib\/auth"/)
})

test("CSV hücreleri formül nötrlemesiyle yazılır (#1201)", () => {
  expect(read("src/lib/branches/branch-export-db.ts")).toContain("neutralizeFormulas: true")
})

test("şube kapatma diyaloğu düz bağlantıyla indirir, fetch yok (#1201)", () => {
  const src = read("src/components/billing/branch-close-section.tsx")
  expect(src).toContain("/api/branches/${")
  expect(src).toContain("download")
  expect(src).not.toContain("fetch(")
  for (const meta of Object.values(BRANCH_EXPORT_META)) expect(src).toContain(`"${meta.label}"`)
})

test("alış fiyatı, tedarikçi ve iç not sorguya girmez (#1201)", () => {
  const src = read("src/lib/branches/branch-export-db.ts")
  for (const banned of ["purchasePrice", "supplier", "internalNote"]) expect(src).not.toContain(banned)
})
