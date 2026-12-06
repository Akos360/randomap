// 3D terrain with level of detail. The relief grid is cut into chunks; each
// chunk is a THREE.LOD holding the same patch at several resolutions, and
// three.js shows the one that suits its distance from the camera. Normals
// come from the full-resolution grid, so neighbouring chunks at different
// levels light identically, and a short skirt hangs from every chunk edge to
// hide the hairline gaps where their resolutions meet.
import * as THREE from 'three'

export interface TerrainOptions {
  /** Grid steps per level, finest first, e.g. [1, 2, 4, 8]. */
  steps: number[]
  /** Camera distance at which each level takes over. */
  distances: number[]
  chunks: number
  size: number
}

const SKIRT = 6

export function buildTerrain(relief: Float32Array, material: THREE.Material, opt: TerrainOptions): THREE.Group {
  const n = Math.round(Math.sqrt(relief.length))
  const q = n - 1 // quads per side
  const g = opt.size / q

  // Full-resolution normals, shared by every level.
  const normals = new Float32Array(n * n * 3)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const l = relief[j * n + Math.max(0, i - 1)], r = relief[j * n + Math.min(q, i + 1)]
      const u = relief[Math.max(0, j - 1) * n + i], d = relief[Math.min(q, j + 1) * n + i]
      const nx = (l - r) / (2 * g), nz = (u - d) / (2 * g)
      const len = Math.hypot(nx, 1, nz)
      const k = 3 * (j * n + i)
      normals[k] = nx / len; normals[k + 1] = 1 / len; normals[k + 2] = nz / len
    }
  }

  const group = new THREE.Group()
  const per = q / opt.chunks
  for (let cj = 0; cj < opt.chunks; cj++) {
    for (let ci = 0; ci < opt.chunks; ci++) {
      const lod = new THREE.LOD()
      const centre = new THREE.Vector3(((ci + 0.5) * per) * g - opt.size / 2, 0, ((cj + 0.5) * per) * g - opt.size / 2)
      lod.position.copy(centre)
      opt.steps.forEach((step, level) => {
        const mesh = new THREE.Mesh(chunkGeometry(relief, normals, n, ci * per, cj * per, per, step, g, opt.size, centre), material)
        mesh.castShadow = true
        mesh.receiveShadow = true
        lod.addLevel(mesh, opt.distances[level])
      })
      group.add(lod)
    }
  }
  return group
}

function chunkGeometry(relief: Float32Array, normals: Float32Array, n: number, i0: number, j0: number, per: number,
  step: number, g: number, size: number, centre: THREE.Vector3): THREE.BufferGeometry {
  const m = per / step + 1 // vertices per side
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []
  const add = (i: number, j: number, drop: number) => {
    const k = j * n + i
    pos.push(i * g - size / 2 - centre.x, relief[k] - drop, j * g - size / 2 - centre.z)
    nor.push(normals[3 * k], normals[3 * k + 1], normals[3 * k + 2])
    uv.push(i / (n - 1), 1 - j / (n - 1)) // canvas row 0 is the north edge
    return pos.length / 3 - 1
  }
  for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) add(i0 + a * step, j0 + b * step, 0)
  for (let b = 0; b < m - 1; b++) {
    for (let a = 0; a < m - 1; a++) {
      const v = b * m + a
      idx.push(v, v + m, v + 1, v + 1, v + m, v + m + 1)
    }
  }
  // Skirt: each edge vertex gets a twin hanging below it.
  const edge = (list: number[], flip: boolean) => {
    const low = list.map((v) => add(i0 + (v % m) * step, j0 + Math.floor(v / m) * step, SKIRT))
    for (let s = 0; s < list.length - 1; s++) {
      const a = list[s], b = list[s + 1], c = low[s], d = low[s + 1]
      if (flip) idx.push(a, b, c, b, d, c)
      else idx.push(a, c, b, b, c, d)
    }
  }
  const range = Array.from({ length: m }, (_, k) => k)
  edge(range, true)                                  // north
  edge(range.map((k) => (m - 1) * m + k), false)     // south
  edge(range.map((k) => k * m), false)               // west
  edge(range.map((k) => k * m + m - 1), true)        // east

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeBoundingSphere()
  return geo
}
