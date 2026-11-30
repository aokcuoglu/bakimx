import * as THREE from "three"

/** Front three-quarter view, matching how a workshop first walks up to the car. */
export const HOME_DIRECTION = new THREE.Vector3(3.3, 1.45, 3.7).normalize()

/** Share of the canvas the car may fill on its widest/tallest side in the home view. */
const FRAME_FILL = 0.94

/** Upper bound on the silhouette points kept per model; enough to trace the body, cheap to refit on resize. */
const MAX_SILHOUETTE_POINTS = 6000

const WORLD_UP = new THREE.Vector3(0, 1, 0)
const scratch = new THREE.Vector3()

/**
 * World-space vertex sample of every mesh under `root` (its world matrices must be current). The
 * home fit runs on these instead of the bounding box: a car's rounded corners sit well inside the
 * box, and fitting the box corners framed it smaller than before (#1164).
 */
export function silhouettePoints(root: THREE.Object3D): THREE.Vector3[] {
  const meshes: THREE.Mesh[] = []
  let total = 0
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return
    const position = obj.geometry.getAttribute("position")
    if (!position) return
    meshes.push(obj)
    total += position.count
  })
  const stride = Math.max(1, Math.ceil(total / MAX_SILHOUETTE_POINTS))
  const points: THREE.Vector3[] = []
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position")
    for (let i = 0; i < position.count; i += stride) {
      points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld))
    }
  }
  return points
}

/**
 * Camera distance on the home direction (looking at the origin) at which every point lands inside
 * FRAME_FILL of the canvas. Fitting the car as seen from that angle, rather than its bounding
 * sphere, lets it fill the frame — on a narrow phone canvas the sphere left it at ~60% of the width.
 */
export function homeFitDistance(points: readonly THREE.Vector3[], fovDegrees: number, aspect: number) {
  const tanV = Math.tan(THREE.MathUtils.degToRad(fovDegrees) / 2) * FRAME_FILL
  const tanH = tanV * aspect
  const forward = scratch.copy(HOME_DIRECTION).negate()
  const right = new THREE.Vector3().crossVectors(forward, WORLD_UP).normalize()
  const up = new THREE.Vector3().crossVectors(right, forward)
  let distance = 0
  for (const point of points) {
    // A point's depth along the view ray is distance − point·home; solve for the distance at which
    // its sideways and vertical offsets just touch the frame.
    const along = point.dot(HOME_DIRECTION)
    distance = Math.max(distance, Math.abs(point.dot(right)) / tanH + along, Math.abs(point.dot(up)) / tanV + along)
  }
  return distance
}
