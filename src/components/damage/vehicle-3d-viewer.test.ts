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
  expect(VIEWER).toMatch(/onPointerMove=\{[\s\S]*?if \(e\.pointerType !== "mouse"\) \{[\s\S]*?cancelTouchTap\(\)[\s\S]*?return\n/)
})

/**
 * #1182 — telefonda hover yok: dokunulan panel mavi olmadan pencere açılıyordu, hangi panelin
 * seçildiği görünmüyordu. Dokunuş önce vurgular, pencere kısa gecikmeyle açılır; açıkken
 * `activeZone` paneli mavi tutar (hasarlı olsa da).
 */
test("dokunuş paneli hemen vurgular, pencere gecikmeyle açılır", () => {
  // En yakın panel seçilir: R3F her kesişim için çağırır, durdurulmazsa arka yüz kazanıyordu.
  expect(VIEWER).toMatch(/onPointerDown=\{\(e: ThreeEvent<PointerEvent>\) => \{[\s\S]*?e\.stopPropagation\(\)\n\s*const zone/)
  expect(VIEWER).toMatch(/onPointerDown=\{[\s\S]*?setPressed\(touchTap\.current\.zone\)/)
  expect(VIEWER).toMatch(/window\.setTimeout\(\(\) => \{[\s\S]*?onZoneClick\(start\.zone\)[\s\S]*?\}, TOUCH_OPEN_DELAY_MS\)/)
  expect(VIEWER).toContain("useEffect(() => () => window.clearTimeout(openTimer.current), [])")
})

test("sürükleme, ikinci parmak ve iptal vurguyu bırakır", () => {
  expect(VIEWER).toContain("const cancelTouchTap = () => { touchTap.current = null; setPressed(null) }")
  expect(VIEWER).toContain("onPointerCancel={cancelTouchTap}")
  expect(VIEWER).toMatch(/onPointerUp=\{[\s\S]*?multiTouch\.current[\s\S]*?setPressed\(null\)\n\s*return/)
})

test("seçili panel (basılı ya da penceresi açık) hasar rengine rağmen mavi", () => {
  expect(VIEWER).toContain("const selected = pressed ?? (activeZone && isZone(activeZone) ? activeZone : null)")
  expect(VIEWER).toContain("const tint = selected === zone ? HOVER_TINT : marks[zone]?.length ? DAMAGE_TINT")
  const MAP = readFileSync(join(import.meta.dir, "vehicle-damage-map.tsx"), "utf8")
  expect(MAP.match(/activeZone=\{activeZone\}/g)).toHaveLength(2)
  const CAPTURE = readFileSync(join(import.meta.dir, "..", "intake", "damage-capture.tsx"), "utf8")
  expect(CAPTURE).toContain("activeZone={dialogOpen ? selectedZone : null}")
})

test("ikinci parmak dokunuşu iptal eder (pinch seçim sayılmaz)", () => {
  expect(VIEWER).toContain("multiTouch.current")
  expect(VIEWER).toContain("event.touches.length > 1")
})
