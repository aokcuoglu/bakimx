import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const VIEWER = readFileSync(join(import.meta.dir, "vehicle-3d-viewer.tsx"), "utf8")

/**
 * #1164 — telefonda 3B araçta panel seçilemiyordu: seçim yalnız tarayıcının dokunuştan sonra
 * ürettiği `click`e bağlıydı, iOS Safari dokunuşta sayfa değişirse (hover etiketi) onu yutuyor.
 */
test("dokunmatik seçim pointerdown/up ile tanınır, click'e bağlı değildir", () => {
  expect(VIEWER).toContain("onPointerDown={")
  expect(VIEWER).toContain("onPointerUp={")
  expect(VIEWER).toContain("TOUCH_TAP_TOLERANCE_PX")
  expect(VIEWER).toMatch(/onPointerUp=\{[\s\S]*?onZoneClick\(start\.zone\)/)
})

test("dokunuşun yankı click'i diyaloğa düşmez (touchend preventDefault, pasif değil)", () => {
  expect(VIEWER).toMatch(/addEventListener\("touchend", [^,]+, \{ passive: false \}\)/)
  expect(VIEWER).toContain("TOUCH_CLICK_ECHO_MS")
})

test("hover vurgusu yalnız farede; dokunmatikte takılı renk kalmaz", () => {
  expect(VIEWER).toMatch(/onPointerMove=\{[\s\S]*?pointerType !== "mouse"\) return/)
})

test("ikinci parmak dokunuşu iptal eder (pinch seçim sayılmaz)", () => {
  expect(VIEWER).toContain("multiTouch.current")
  expect(VIEWER).toContain("event.touches.length > 1")
})
