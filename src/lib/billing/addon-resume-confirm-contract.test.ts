import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("Paketler satırındaki 'İptali geri al' tek tıkla yazmaz, ücret onayından geçer (#1219)", () => {
  const dialog = read("src/components/billing/addon-cancel-dialog.tsx")
  // Yazım yalnız onay penceresinde: satırda ikinci (tek tıklık) bir resumeAddon çağrısı yok.
  expect(dialog.match(/resumeAddon\(/g)).toHaveLength(1)
  const dialogStart = dialog.indexOf("export function AddonResumeDialog")
  expect(dialog.indexOf("resumeAddon(")).toBeGreaterThan(dialogStart)

  const rowStart = dialog.indexOf("export function AddonCancelRowAction")
  const row = dialog.slice(rowStart, dialog.indexOf("\nexport function", rowStart + 1))
  expect(row).toContain("addonResumeTarget(")
  expect(row).toContain("<AddonResumeDialog")
  // Başarıda tetikleyici kalkar; odak satıra (tabIndex=-1, #1193) döner.
  expect(row).toContain("addonRowId(")
  expect(row).toContain("onCloseAutoFocus")
})
