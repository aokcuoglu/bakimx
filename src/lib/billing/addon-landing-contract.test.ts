import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(import.meta.dir, "..", "..", "..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

test("paketler sayfası ?addon kararına sunucunun baktığı bekleyen şube iptalini geçirir (#1179)", () => {
  const src = read("src/app/(app)/settings/plans/page.tsx")
  expect(src).toContain("resolveAddonLanding(")
  // `pendingCancel` değil `pending`: sunucu vadesi gelmiş iptali denetimden önce uygular.
  expect(src).toContain("branchCancelPending: addonCancel.branchSlots.pending")
})

test("paketler sayfası VIN/OCR gibi kalemlerin bekleyen iptallerini de geçirir (#1193)", () => {
  const src = read("src/app/(app)/settings/plans/page.tsx")
  expect(src).toContain("addonCancelPending: addonCancel.pending")
})
