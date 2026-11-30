import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const read = (...p: string[]) => readFileSync(join(import.meta.dir, ...p), "utf8")
const BUTTONS = read("photo-source-buttons.tsx")
const ANNOTATE = read("photo-annotate.tsx")
const DETAIL = read("..", "orders", "work-order-detail.tsx")

/**
 * #899 — PC'de `capture` yok sayılır; Kamera ve Galeri aynı dosya seçiciyi
 * açıyordu. Fare cihazında tek "Dosyadan seç", dokunmatikte Kamera / Galeri.
 * Ayrım CSS medya sorgusuyla (hidrasyon farkı yok), JS dalı değil.
 */
test("dokunmatikte Kamera / Galeri, farede tek Dosyadan seç (CSS ile)", () => {
  expect(BUTTONS).toContain('className="grid grid-cols-2 gap-2 pointer-fine:hidden"')
  expect(BUTTONS).toContain('className="hidden pointer-fine:grid"')
  expect(BUTTONS).toContain("<Camera /> Kamera")
  expect(BUTTONS).toContain("<Images /> Galeri")
  expect(BUTTONS).toContain("<Upload /> Dosyadan seç")
  expect(BUTTONS).not.toContain("matchMedia")
})

/** #886 — uzun etiket telefonda 44px düğmeye sığmıyordu; geri dönmez. */
test("iki ekran ortak bileşeni kullanır, uzun etiket geri gelmez", () => {
  for (const src of [ANNOTATE, DETAIL]) {
    expect(src).toContain("<PhotoSourceButtons")
    expect(src).not.toContain("Galeriden seç")
    expect(src).not.toContain("Foto çek")
  }
})

/**
 * #1161 — `capture="environment"` telefonda seçiciyi atlayıp kamerayı açar;
 * yanında `capture`'sız bir dosya girdisi yoksa galeriden seçim imkânsızdır
 * (Dış Alım kutu fotoğrafında böyle kalmıştı). Kamera girdisi olan her dosya
 * ikinci, capture'sız girdiyi de taşımalı.
 */
const SRC = join(import.meta.dir, "..", "..")
/** Geçiş bekleyen dosyalar — issue numarasıyla. */
const CAMERA_ONLY_PENDING: Record<string, string> = {
  "components/technician/technician-photo-upload.tsx": "#1161 Takip: teknisyen iş ekranı fotoğrafı",
}

test("capture'lı her dosya girdisinin yanında galeri girdisi var", () => {
  const glob = new Bun.Glob("**/*.tsx")
  const offenders: string[] = []
  let scanned = 0
  for (const rel of glob.scanSync(SRC)) {
    if (rel.startsWith("components/ui/")) continue
    const src = readFileSync(join(SRC, rel), "utf8")
    const captures = (src.match(/capture="/g) ?? []).length
    if (captures === 0) continue
    scanned++
    const fileInputs = (src.match(/type="file"/g) ?? []).length
    if (fileInputs <= captures && !CAMERA_ONLY_PENDING[rel]) offenders.push(rel)
  }
  expect(scanned).toBeGreaterThan(0)
  expect(offenders).toEqual([])
})

test("Dış Alım kutu fotoğrafı ortak Kamera / Galeri düğmelerini kullanır", () => {
  for (const src of [read("..", "parts", "part-box-capture.tsx"), read("..", "purchases", "purchase-detail-dialog.tsx")]) {
    expect(src).toContain("<PhotoSourceButtons")
    expect(src).toContain('capture="environment"')
  }
})
