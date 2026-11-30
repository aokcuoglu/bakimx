import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const WIZARD = readFileSync(join(import.meta.dir, "vehicle-entry-wizard.tsx"), "utf8")
const CARD = readFileSync(join(import.meta.dir, "vehicle-photo-capture.tsx"), "utf8")

/**
 * #1117 — Kabulde araç fotoğrafı zorunlu değil. Fotoğraf eksikliği Devam'ı
 * durdurmaz ve üstteki kırmızı hata kutusuna düşmez; kartın içinde sarı bir
 * uyarı olarak görünür. Kapının geri eklenmesi ne TypeScript'e ne lint'e
 * takılır, sözleşme kaynak üzerinden korunuyor.
 */
test("#1117: sihirbaz fotoğrafsız Devam'ı hata ile durdurmaz", () => {
  expect(WIZARD).not.toContain('return "Aracın fotoğrafını çekin."')
  expect(WIZARD).not.toContain("setPhotoMissing")
  expect(WIZARD).not.toMatch(/invalid=\{/)
})

test("#1117: fotoğraf kartı zorunluluk işareti ve kırmızı çerçeve taşımaz", () => {
  expect(CARD).not.toContain("çekin *")
  expect(CARD).not.toContain("border-destructive")
})

test("#1117: fotoğraf yokken kartın içinde sarı uyarı notu var", () => {
  expect(CARD).toContain('<Alert variant="warning" role="note">')
  expect(CARD).toContain("Fotoğraf çekilmedi.")
})

test("#1117: fotoğraf yokken yeni araçta marka ekranda seçilir", () => {
  // Marka DB'de zorunlu ve normalde fotoğraftan okunur; fotoğrafsız akışın
  // gerçekten açık olması için alanın bu koşulla çizilmesi gerekir.
  expect(WIZARD).toMatch(/\{!duplicate && !vehiclePhoto && \(\s*<div[^>]*>\s*<VehicleBrandModelPicker/)
  expect(WIZARD).toContain("modelOptional")
  expect(WIZARD).not.toContain("Marka girilmedi.")
})
