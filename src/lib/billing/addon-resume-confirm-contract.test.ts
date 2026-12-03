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

test("satırda ret diyalogda kalıcı uyarıdır, başarıdan sonra tetikleyici yenileme bitene dek kapalıdır (#1219)", () => {
  const dialog = read("src/components/billing/addon-cancel-dialog.tsx")
  const rowStart = dialog.indexOf("export function AddonCancelRowAction")
  const row = dialog.slice(rowStart, dialog.indexOf("\nexport function", rowStart + 1))
  // Ret: tost yok, diyalog açık kalır; satır diyalog kapandıktan sonra yenilenir.
  expect(row).toContain("failureToast={false}")
  expect(row).toContain("failureInline")
  expect(row).toContain("refreshOnClose.current = true")
  // Çift dokunuş: yenileme sürerken tetikleyici kapalı ve açılış yok sayılır.
  expect(row).toContain("startRefresh(() => router.refresh())")
  expect(row).toContain("disabled={refreshing}")
  expect(row).toContain("if (refreshing) return")

  const resumeStart = dialog.indexOf("export function AddonResumeDialog")
  const resume = dialog.slice(resumeStart)
  expect(resume).toContain("failureInline = false")
  expect(resume).toContain('<Alert variant="destructive">')
  // Satır içi ret diyaloğu kapatmaz; şube paneli (failureInline yok) eskisi gibi kapatır.
  expect(resume).toMatch(/if \(failureInline\) setInlineError\(message\)\s*else onOpenChange\(false\)/)
  expect(read("src/components/branches/branch-slots-exhausted-panel.tsx")).not.toContain("failureInline")
})
