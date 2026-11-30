import { expect, test } from "bun:test"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

function actionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`)
  expect(start).toBeGreaterThan(-1)
  const next = source.indexOf("\nexport async function ", start + 1)
  return source.slice(start, next === -1 ? undefined : next)
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "migrations" || entry.startsWith(".")) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(full) && !/\.(test|e2e)\.ts$/.test(full)) out.push(full)
  }
  return out
}

test("admin ek ruhsat okuma hakkı: yetki kapısı, doğrulama, hesap kilidi ve denetim kaydı (#1113)", () => {
  const fn = actionBody(read("src/app/admin/actions.ts"), "setWorkshopOcrExtraScans")
  expect(fn).toContain('requireAdminCapability("manageWorkshops")')
  expect(fn).toContain("ocrExtraScansSchema.safeParse(")
  expect(fn).toContain('kind: "customer"')
  expect(fn).toContain("resolveBillingAccount(self, tx)")
  expect(fn).toContain("lockAccountThenBranchesTx(")
  expect(fn).toContain('"admin_ocr_extra_scans_set"')
  expect(fn).toContain("before,")
  expect(fn).toContain("after,")
  // Önceki değer ham kolondan değil, bu ay geçerli haktan okunur (geçen ayın hakkı "önce" sayılmaz).
  expect(fn).toContain("activeOcrExtraScans(account, now)")
  // Ay anahtarı İstanbul ayının başlangıcıdır; 0 yazılırsa ay da silinir.
  expect(fn).toContain("ocrExtraScansMonth: after > 0 ? monthStart : null")
  expect(fn).toContain("istanbulMonthStart(now)")
  // Kilit okumadan, okuma yazımdan önce.
  expect(fn.indexOf("lockAccountThenBranchesTx(")).toBeLessThan(fn.indexOf("activeOcrExtraScans("))
  expect(fn.indexOf("activeOcrExtraScans(")).toBeLessThan(fn.indexOf("tx.workshop.update("))
})

test("ocrExtraScans yalnız admin eyleminde yazılır (#1113)", () => {
  const writers = [join(root, "src"), join(root, "scripts"), join(root, "prisma")]
    .flatMap((dir) => walk(dir))
    .filter((file) => {
      const source = readFileSync(file, "utf8")
      // Prisma `data: { … }` yazımı ya da ham SQL'de kolon adı.
      return /data:\s*\{[^{}]*\bocrExtraScans/.test(source) || /Raw\w*\s*\(?`[^`]*"ocrExtraScans/.test(source)
    })
    .map((file) => relative(root, file))
    .sort()
  expect(writers).toEqual(["src/app/admin/actions.ts"])
})

test("kiracı yüzeyinde ek hak yazan yol yok; panel istemci güvenli modülü kullanır (#1113)", () => {
  const panel = read("src/components/billing/billing-usage-panel.tsx")
  expect(panel).toContain('from "@/lib/ocr/fair-use-shared"')
  expect(panel).not.toContain('from "@/lib/ocr/fair-use"')
  expect(panel).toContain("ocrFairUseExtraNote(")
  expect(read("src/app/admin/workshop-ocr-allowance-form.tsx")).toContain("setWorkshopOcrExtraScans(")
})
