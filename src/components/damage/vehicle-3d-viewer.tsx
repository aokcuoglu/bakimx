"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react"
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber"
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from "@react-three/drei"
import * as THREE from "three"
import { RotateCcw } from "lucide-react"
import { VEHICLE_ZONES } from "@/lib/constants"
import { Button } from "@/components/ui/button"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { cn } from "@/lib/utils"
import { HOME_DIRECTION, homeFitDistance, silhouettePoints } from "./vehicle-3d-framing"
import { VEHICLE_3D_MODELS, VIEWER_HEIGHT, type Vehicle3DModel, type ViewerSize } from "./vehicle-3d-models"

type ZoneId = keyof typeof VEHICLE_ZONES
export type Vehicle3DViewerProps = {
  model: Vehicle3DModel
  /** Permanent damage numbers per zone, used for the tint and the number callouts. */
  marks: Partial<Record<string, number[]>>
  onZoneClick?: (zone: string) => void
  /** Zone whose damage editor is open; it stays highlighted while the editor is up (#1182). */
  activeZone?: string | null
  size?: ViewerSize
}

// WebGL cannot read CSS custom properties; these mirror the warning / primary theme tones.
const DAMAGE_TINT = new THREE.Color("#f59e0b")
const HOVER_TINT = new THREE.Color("#3b82f6")
// Roles the viewer recolours; trim, chrome and tyres keep their colour so the car stays legible.
const TINTED_ROLES = new Set(["paint", "glass", "lens", "lens_red", "rim"])
const isZone = (name: string): name is ZoneId => name in VEHICLE_ZONES
/** A pointer that travelled further than this between down and up was a rotate, not a tap. */
const TAP_TOLERANCE_PX = 6
/** A fingertip wobbles more than a mouse; a touch within this many CSS px is still a tap. */
const TOUCH_TAP_TOLERANCE_PX = 12
/** A click this soon after a touch tap is the browser's synthesized echo of that same tap. */
const TOUCH_CLICK_ECHO_MS = 800
/**
 * A phone has no hover, so a tap shows the highlight first and opens the editor after this long —
 * otherwise the dialog covers the car before the user sees which panel was picked (#1182).
 */
const TOUCH_OPEN_DELAY_MS = 300

type ZoneAnchor = { center: THREE.Vector3; facing: THREE.Vector3 }

type Triangle = { normal: THREE.Vector3; area: number; centroid: THREE.Vector3 }

/** World-space triangles of a zone, each normal flipped to point away from the car's centre. */
function outwardTriangles(meshes: THREE.Mesh[], carCenter: THREE.Vector3): Triangle[] {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), edge = new THREE.Vector3()
  const triangles: Triangle[] = []
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute("position")
    const index = mesh.geometry.getIndex()
    const count = index ? index.count : pos.count
    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld)
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld)
      const normal = new THREE.Vector3().subVectors(b, a).cross(edge.subVectors(c, a))
      const area = normal.length() / 2
      if (area === 0) continue
      const centroid = new THREE.Vector3().addVectors(a, b).add(c).divideScalar(3)
      if (normal.dot(edge.subVectors(centroid, carCenter)) < 0) normal.negate()
      triangles.push({ normal: normal.normalize(), area, centroid })
    }
  }
  return triangles
}

/**
 * Where a zone faces (area-weighted outward normal) and where its badge sits: the area-weighted
 * centre of the triangles that face that way, i.e. on the visible skin rather than inside the body.
 * Returns null when the triangles point every which way and no single direction dominates.
 */
function placeAnchor(triangles: Triangle[]): ZoneAnchor | null {
  const facing = new THREE.Vector3()
  let total = 0
  for (const t of triangles) { facing.addScaledVector(t.normal, t.area); total += t.area }
  if (!total || facing.length() / total < 0.25) return null
  facing.normalize()
  const center = new THREE.Vector3()
  let weight = 0
  for (const t of triangles) if (t.normal.dot(facing) > 0.6) { center.addScaledVector(t.centroid, t.area); weight += t.area }
  return weight ? { center: center.divideScalar(weight), facing } : null
}


function CarModel({ model, marks, onZoneClick, activeZone, hovered, setHovered, pressed, setPressed, multiTouch, onReady }: Vehicle3DViewerProps & { hovered: ZoneId | null; setHovered: (zone: ZoneId | null) => void; pressed: ZoneId | null; setPressed: (zone: ZoneId | null) => void; multiTouch: RefObject<boolean>; onReady: (anchors: Map<ZoneId, ZoneAnchor>, silhouette: THREE.Vector3[]) => void }) {
  const { scene } = useGLTF(VEHICLE_3D_MODELS[model].url, false, true)
  // Every zone gets its own material copies so tinting one panel never bleeds into another.
  const { root, zones, ground, silhouette } = useMemo(() => {
    const root = scene.clone(true)
    type ZoneEntry = { meshes: THREE.Mesh[]; base: Map<THREE.Material, THREE.Color>; center: THREE.Vector3; facing: THREE.Vector3 }
    const zones = new Map<ZoneId, ZoneEntry>()
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return
      obj.material = (obj.material as THREE.MeshStandardMaterial).clone()
      const zone = obj.parent && isZone(obj.parent.name) ? obj.parent.name : isZone(obj.name) ? obj.name : null
      if (!zone) return
      const entry: ZoneEntry = zones.get(zone) ?? { meshes: [], base: new Map(), center: new THREE.Vector3(), facing: new THREE.Vector3() }
      entry.meshes.push(obj)
      entry.base.set(obj.material, (obj.material as THREE.MeshStandardMaterial).color.clone())
      zones.set(zone, entry)
    })
    root.updateMatrixWorld(true)
    const carCenter = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3())
    for (const entry of zones.values()) {
      const triangles = outwardTriangles(entry.meshes, carCenter)
      let anchor = placeAnchor(triangles)
      // Zones spread around the car (the four wheels) have no direction of their own: pin their
      // badge to the front-left corner, the one the home camera looks at.
      if (!anchor) anchor = placeAnchor(triangles.filter((t) => t.centroid.x > carCenter.x && t.centroid.z > carCenter.z))
      if (anchor) { entry.center.copy(anchor.center); entry.facing.copy(anchor.facing) }
      else new THREE.Box3().setFromObject(entry.meshes[0].parent ?? entry.meshes[0]).getCenter(entry.center)
    }
    const box = new THREE.Box3().setFromObject(root)
    return { root, zones, ground: box.min.y, silhouette: silhouettePoints(root) }
  }, [scene])

  useEffect(() => onReady(zones, silhouette), [onReady, zones, silhouette])

  // The picked panel (finger down, or its editor open) is blue even when it already carries damage:
  // that is the panel the user is about to add to, and amber would hide the choice (#1182).
  const selected = pressed ?? (activeZone && isZone(activeZone) ? activeZone : null)
  useEffect(() => {
    for (const [zone, entry] of zones) {
      const lit = selected === zone || hovered === zone
      const tint = selected === zone ? HOVER_TINT : marks[zone]?.length ? DAMAGE_TINT : hovered === zone ? HOVER_TINT : null
      for (const mesh of entry.meshes) {
        const material = mesh.material as THREE.MeshStandardMaterial
        const base = entry.base.get(material)!
        const tinted = tint && TINTED_ROLES.has(material.name)
        material.color.copy(tinted ? base.clone().lerp(tint, material.name === "paint" ? 0.78 : 0.55) : base)
        material.emissive.copy(tinted && lit ? tint : new THREE.Color(0)).multiplyScalar(0.12)
      }
    }
  }, [zones, marks, hovered, selected])

  const zoneOf = (event: ThreeEvent<PointerEvent | MouseEvent>): ZoneId | null => {
    const obj = event.object
    return obj.parent && isZone(obj.parent.name) ? obj.parent.name : isZone(obj.name) ? obj.name : null
  }

  // Touch taps are recognised from pointerdown/up, not from `click` (#1164): a phone only
  // synthesizes that click when nothing on the page changed during the touch, and iOS Safari drops
  // it outright — the panel could not be picked on a phone. The viewer cancels the echo click
  // itself (touchend preventDefault), so the dialog the tap opens never receives it.
  const touchTap = useRef<{ pointerId: number; x: number; y: number; zone: ZoneId } | null>(null)
  const lastTouchTap = useRef(0)
  const openTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(openTimer.current), [])
  // A finger that drags, pinches or leaves the car was rotating, not picking: drop the highlight.
  const cancelTouchTap = () => { touchTap.current = null; setPressed(null) }

  return <>
    <primitive
      object={root}
      onPointerMove={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation()
        // Hover is a mouse affordance; on touch it would leave a stuck tint after the finger lifts.
        // Touch shows the `pressed` highlight instead, held only while the finger could still tap.
        if (e.pointerType !== "mouse") {
          const start = touchTap.current
          if (start && (multiTouch.current || Math.hypot(e.clientX - start.x, e.clientY - start.y) > TOUCH_TAP_TOLERANCE_PX)) cancelTouchTap()
          return
        }
        const zone = zoneOf(e)
        if (zone !== hovered) setHovered(zone)
      }}
      onPointerOut={(e: ThreeEvent<PointerEvent>) => {
        setHovered(null)
        if (touchTap.current?.pointerId === e.pointerId) cancelTouchTap()
      }}
      onPointerDown={(e: ThreeEvent<PointerEvent>) => {
        // R3F calls this once per mesh the ray crosses, nearest first: without stopping here the
        // farthest panel (the far side, seen through the glass) won the tap (#1182).
        e.stopPropagation()
        const zone = e.pointerType === "mouse" || !onZoneClick ? null : zoneOf(e)
        // Only the first finger can tap; a second one (anywhere on the canvas) makes it a pinch.
        touchTap.current = zone && e.isPrimary ? { pointerId: e.pointerId, x: e.clientX, y: e.clientY, zone } : null
        if (touchTap.current) {
          window.clearTimeout(openTimer.current)
          setPressed(touchTap.current.zone)
        }
      }}
      onPointerUp={(e: ThreeEvent<PointerEvent>) => {
        const start = touchTap.current
        if (!start || start.pointerId !== e.pointerId) return
        touchTap.current = null
        if (multiTouch.current || !onZoneClick || Math.hypot(e.clientX - start.x, e.clientY - start.y) > TOUCH_TAP_TOLERANCE_PX || zoneOf(e) !== start.zone) {
          setPressed(null)
          return
        }
        e.stopPropagation()
        lastTouchTap.current = performance.now()
        // The panel stays blue for the delay; once the editor opens, `activeZone` keeps it blue.
        openTimer.current = window.setTimeout(() => {
          openTimer.current = undefined
          setPressed(null)
          onZoneClick(start.zone)
        }, TOUCH_OPEN_DELAY_MS)
      }}
      onPointerCancel={cancelTouchTap}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        if (performance.now() - lastTouchTap.current < TOUCH_CLICK_ECHO_MS) return
        const zone = zoneOf(e)
        if (zone && onZoneClick && e.delta <= TAP_TOLERANCE_PX) onZoneClick(zone)
      }}
    />
    <ContactShadows position={[0, ground + 0.002, 0]} opacity={0.42} scale={7} blur={2.4} far={2} resolution={512} />
  </>
}

/**
 * Moves the DOM damage badges onto their panels every frame. Badges live outside the canvas in the
 * normal React tree (drei's <Html> mounts a root per badge, which React 19 warns about on unmount).
 * A badge hides once its panel turns away from the camera, so far-side numbers never show through
 * the body; a zone whose direction could not be determined keeps its badge visible.
 */
const projected = new THREE.Vector3()
const toCamera = new THREE.Vector3()
/** Places one badge over its panel; kept outside the component because it writes to the DOM node. */
function placeBadge(el: HTMLDivElement, anchor: ZoneAnchor | undefined, camera: THREE.Camera, width: number, height: number) {
  if (!anchor) { el.style.visibility = "hidden"; return }
  const facing = anchor.facing.lengthSq() < 0.5 || toCamera.subVectors(camera.position, anchor.center).normalize().dot(anchor.facing) > 0.05
  projected.copy(anchor.center).project(camera)
  el.style.visibility = facing ? "visible" : "hidden"
  el.style.transform = `translate(${((projected.x + 1) / 2) * width}px, ${((1 - projected.y) / 2) * height}px) translate(-50%, -50%)`
}

function BadgeProjector({ anchors, badges }: { anchors: Map<ZoneId, ZoneAnchor>; badges: RefObject<Map<string, HTMLDivElement>> }) {
  useFrame(({ camera, size }) => {
    for (const [zone, el] of badges.current) placeBadge(el, anchors.get(zone as ZoneId), camera, size.width, size.height)
  })
  return null
}

type Orbit = { target: THREE.Vector3; update: () => void; minDistance: number; maxDistance: number }

/** Puts the camera on the home direction at a distance that fits the car into the canvas aspect. */
function frameCar(camera: THREE.PerspectiveCamera, orbit: Orbit | null, silhouette: readonly THREE.Vector3[], width: number, height: number) {
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  const distance = homeFitDistance(silhouette, camera.fov, camera.aspect)
  camera.position.copy(HOME_DIRECTION).multiplyScalar(distance)
  if (!orbit) return
  // The home view is framed tightly, so leave room to pull back for the long side profile.
  orbit.minDistance = distance * 0.5
  orbit.maxDistance = distance * 1.9
  orbit.target.set(0, 0, 0)
  orbit.update()
}

/** Keeps the whole car in frame for any canvas aspect; re-runs on resize and on "reset view". */
function FitCamera({ signal, silhouette }: { signal: number; silhouette: readonly THREE.Vector3[] }) {
  const { camera, controls, size } = useThree()
  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) frameCar(camera, controls as unknown as Orbit | null, silhouette, size.width, size.height)
  }, [signal, silhouette, camera, controls, size.width, size.height])
  return null
}

export default function Vehicle3DViewer(props: Vehicle3DViewerProps) {
  const [hovered, setHovered] = useState<ZoneId | null>(null)
  const [pressed, setPressed] = useState<ZoneId | null>(null)
  const [reset, setReset] = useState(0)
  const [scene, setScene] = useState<{ anchors: Map<ZoneId, ZoneAnchor>; silhouette: THREE.Vector3[] } | null>(null)
  const onReady = useCallback((anchors: Map<ZoneId, ZoneAnchor>, silhouette: THREE.Vector3[]) => setScene({ anchors, silhouette }), [])
  const badges = useRef(new Map<string, HTMLDivElement>())
  const wrapper = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  /** True once a second finger joins the current touch gesture; reset when a new gesture starts. */
  const multiTouch = useRef(false)
  const credit = VEHICLE_3D_MODELS[props.model].credit
  const label = hovered ?? pressed ?? (props.activeZone && isZone(props.activeZone) ? props.activeZone : null)

  useEffect(() => {
    if (wrapper.current) wrapper.current.style.cursor = hovered && props.onZoneClick ? "pointer" : "grab"
  }, [hovered, props.onZoneClick])

  // Taps on the canvas are handled from pointer events (see CarModel). Cancelling touchend stops
  // the browser's echo click, which would otherwise land on the dialog the tap just opened.
  useEffect(() => {
    const el = canvas.current
    if (!el || !props.onZoneClick) return
    const swallowEchoClick = (event: TouchEvent) => { if (event.cancelable) event.preventDefault() }
    const trackFingers = (event: TouchEvent) => { multiTouch.current = event.touches.length > 1 }
    el.addEventListener("touchend", swallowEchoClick, { passive: false })
    el.addEventListener("touchstart", trackFingers, { passive: true })
    return () => { el.removeEventListener("touchend", swallowEchoClick); el.removeEventListener("touchstart", trackFingers) }
  }, [props.onZoneClick])

  return <div className="space-y-1.5">
    <div ref={wrapper} className={cn("relative w-full touch-none select-none overflow-hidden rounded-md bg-muted", VIEWER_HEIGHT[props.size ?? "default"])}>
      <Canvas ref={canvas} dpr={[1, 2]} camera={{ position: [6, 2.6, 6.7], fov: 30, near: 0.1, far: 50 }} gl={{ antialias: true, preserveDrawingBuffer: false }} aria-label="3B araç hasar modeli">
        <ambientLight intensity={0.35} />
        <directionalLight position={[5, 8, 4]} intensity={1.1} />
        <Environment resolution={256}>
          <Lightformer form="rect" intensity={2.2} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[10, 6, 1]} />
          <Lightformer form="rect" intensity={1.2} position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer form="rect" intensity={1.2} position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[8, 2, 1]} />
          <Lightformer form="rect" intensity={0.8} position={[0, 2, 6]} scale={[8, 2, 1]} />
        </Environment>
        <Suspense fallback={null}>
          <CarModel {...props} hovered={hovered} setHovered={setHovered} pressed={pressed} setPressed={setPressed} multiTouch={multiTouch} onReady={onReady} />
        </Suspense>
        <OrbitControls makeDefault enablePan={false} enableDamping minPolarAngle={0.25} maxPolarAngle={Math.PI / 2 - 0.04} />
        {scene && <FitCamera signal={reset} silhouette={scene.silhouette} />}
        {scene && <BadgeProjector anchors={scene.anchors} badges={badges} />}
      </Canvas>
      {Object.entries(props.marks).filter(([, numbers]) => numbers?.length).map(([zone, numbers]) => (
        <div key={zone} ref={(el) => { if (el) badges.current.set(zone, el); else badges.current.delete(zone) }} className="pointer-events-none invisible absolute left-0 top-0 flex gap-0.5">
          {numbers!.map((n) => <span key={n} className="grid size-6 place-items-center rounded-full bg-foreground text-[11px] font-semibold text-background shadow-sm ring-2 ring-card">{n}</span>)}
        </div>
      ))}
      {!scene && <div className="pointer-events-none absolute inset-0 grid place-items-center"><BrandSpinner size={40} label="3B model yükleniyor" /></div>}
      <div className="pointer-events-none absolute bottom-3 left-3 min-h-6 text-sm font-medium" aria-live="polite">
        {label && <span className="rounded-md bg-background/90 px-2 py-1 shadow-sm">{VEHICLE_ZONES[label]}</span>}
      </div>
      <Button type="button" variant="outline" size="icon" className="absolute right-3 top-3" aria-label="Görünümü sıfırla" onClick={() => setReset((n) => n + 1)}><RotateCcw /></Button>
    </div>
    <p className="text-xs text-muted-foreground">
      Döndürmek için sürükleyin, yakınlaştırmak için kaydırın ya da iki parmakla sıkıştırın; hasar eklemek için panele dokunun.{" "}
      <a href={credit.source} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">3B model: {credit.author}</a> (<a href={credit.licenseUrl} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">CC BY 4.0</a>, uyarlandı).
    </p>
  </div>
}
