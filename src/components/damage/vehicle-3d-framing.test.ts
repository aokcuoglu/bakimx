import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js"
import { HOME_DIRECTION, homeFitDistance, silhouettePoints } from "./vehicle-3d-framing"
import { VEHICLE_3D_MODELS } from "./vehicle-3d-models"

const FOV = 30
const ASPECTS = [["telefon", 358 / 340], ["iş emri masaüstü", 1100 / 500], ["kare", 1]] as const

async function loadModel(url: string) {
  const file = readFileSync(path.join(process.cwd(), "public", url))
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(buffer, "", resolve, reject))
  gltf.scene.updateMatrixWorld(true)
  return gltf.scene
}

/** Largest |NDC| of the points seen from the home direction at `distance`. */
function maxNdc(points: THREE.Vector3[], distance: number, aspect: number) {
  const camera = new THREE.PerspectiveCamera(FOV, aspect, 0.1, 100)
  camera.position.copy(HOME_DIRECTION).multiplyScalar(distance)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  let x = 0, y = 0
  for (const point of points) {
    const p = point.clone().project(camera)
    x = Math.max(x, Math.abs(p.x)); y = Math.max(y, Math.abs(p.y))
  }
  return { x, y }
}

/** The framing before #1164: bounding sphere against the narrower field of view, pulled in by 0.82. */
function sphereDistance(root: THREE.Object3D, aspect: number) {
  const vertical = THREE.MathUtils.degToRad(FOV) / 2
  const horizontal = Math.atan(Math.tan(vertical) * aspect)
  const radius = new THREE.Box3().setFromObject(root).getBoundingSphere(new THREE.Sphere()).radius
  return (radius / Math.sin(Math.min(vertical, horizontal))) * 0.82
}

describe("homeFitDistance (#1164)", () => {
  for (const [model, { url }] of Object.entries(VEHICLE_3D_MODELS)) {
    for (const [label, aspect] of ASPECTS) {
      test(`${model} · ${label}: araç kadraja sığar ve uzun kenarını doldurur`, async () => {
        const points = silhouettePoints(await loadModel(url))
        const { x, y } = maxNdc(points, homeFitDistance(points, FOV, aspect), aspect)
        expect(Math.max(x, y)).toBeCloseTo(0.94, 2)
        expect(Math.max(x, y)).toBeLessThanOrEqual(0.9401)
      })
    }

    test(`${model}: geniş iş emri tuvalinde araç eski kadrajdan belirgin büyük`, async () => {
      const root = await loadModel(url)
      const aspect = 1100 / 500
      expect(homeFitDistance(silhouettePoints(root), FOV, aspect)).toBeLessThan(sphereDistance(root, aspect) * 0.8)
    })
  }

  test("nokta örneği üst sınırı aşmaz ama gövdeyi izler", async () => {
    const points = silhouettePoints(await loadModel(VEHICLE_3D_MODELS.sedan.url))
    expect(points.length).toBeLessThanOrEqual(6000)
    expect(points.length).toBeGreaterThan(1000)
  })
})
