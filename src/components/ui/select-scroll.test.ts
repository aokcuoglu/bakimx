import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1172 — `SelectContent` Radix kaydırma oklarını ÇİZMEZ.
 *
 * Radix `SelectScrollUpButton` montajında odaklı kalemi
 * `scrollIntoView({ block: "nearest" })` ile görünüme çeker; dokunmatikte odak
 * açılıştaki ilk kalemde kaldığından liste her kaydırılışta başa geri çekilir.
 * `SelectScrollDownButton` ise parmak üstünden geçince 50 ms'lik otomatik
 * kaydırma sayacı başlatır. İkisi birlikte emüle iPhone'da `scrollTop` 0 ↔ 12
 * arasında sonsuz bir salınım üretti (teknisyen "Fotoğraf Türü" listesi).
 * Liste doğal kaydırılır; oklar geri gelirse bu test düşer.
 */
test("SelectContent Radix kaydırma oklarını çizmez (#1172)", () => {
  const source = readFileSync(join(import.meta.dir, "select.tsx"), "utf8")
  const start = source.indexOf("function SelectContent(")
  const end = source.indexOf("\nfunction ", start + 1)
  expect(start).toBeGreaterThan(-1)
  const body = source.slice(start, end)

  expect(body).toContain("SelectPrimitive.Viewport")
  expect(body).not.toMatch(/ScrollUpButton|ScrollDownButton/)
})
