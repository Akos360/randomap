// The 3D view: terrain textured with the map's own colours, see-through
// animated water, sky and fog, town markers with floating names, orbit
// controls, a fly-around camera and a top-down-to-oblique intro that links it
// to the 2D map. Loaded lazily: three.js only downloads when 3D is opened.
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { area } from '../render2d/geometry'
import { renderTerrainTexture } from '../render2d/draw'
import { PALETTE, TreeKind, type MapModel } from '../render2d/model'
import { rngFromSeed } from '../gen/random'
import { buildHeightfield, sampleRelief, SEA_DEPTH } from './heightfield'
import { buildTerrain } from './terrain'

// Phones and small machines get a lighter scene: fewer pixels, smaller shadow and colour maps.
const nav = navigator as Navigator & { deviceMemory?: number }
const LOW_END = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4
const QUALITY = LOW_END
  ? { dpr: [1, 1.5] as [number, number], shadow: 1024, texture: 2048, steps: [2, 4, 8], distances: [0, 300, 650], denseTrees: false }
  : { dpr: [1, 2] as [number, number], shadow: 2048, texture: 4096, steps: [1, 2, 4, 8], distances: [0, 240, 480, 850], denseTrees: true }
const SKY = '#1e272d'
const SUN = new THREE.Vector3(-0.55, 0.62, -0.55).normalize()

export interface Scene3DProps {
  model: MapModel
  flying: boolean
  onStopFlying: () => void
  reducedMotion: boolean
}

export default function Scene3D(props: Scene3DProps) {
  // Town names are plain DOM elements over the canvas, moved every frame by
  // LabelProjector: crisp text, real fonts, no extra React roots.
  const labelRefs = useRef<(HTMLSpanElement | null)[]>([])
  const named = props.model.island.settlements.settlements.filter((t) => t.kind !== 'village')
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
    <Canvas
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={QUALITY.dpr}
      camera={{ fov: 42, near: 2, far: 5000, position: [0, 1250, 0.01] }}
      gl={{ antialias: true }}
      style={{ touchAction: 'none' }}
      aria-label={`3D view of ${props.model.island.settlements.islandName}`}
    >
      <color attach="background" args={[SKY]} />
      <fog attach="fog" args={[SKY, 1000, 2900]} />
      <hemisphereLight args={['#e9eef0', '#4d5a4c', 0.85]} />
      <directionalLight
        castShadow
        position={SUN.clone().multiplyScalar(900).toArray()}
        intensity={2.1}
        color="#fff3dc"
        shadow-mapSize={[QUALITY.shadow, QUALITY.shadow]}
        shadow-camera-left={-600}
        shadow-camera-right={600}
        shadow-camera-top={600}
        shadow-camera-bottom={-600}
        shadow-camera-far={2500}
        shadow-bias={-0.0004}
      />
      <Terrain model={props.model} />
      <Water />
      <Trees model={props.model} />
      <Settlements model={props.model} />
      <LabelProjector model={props.model} refs={labelRefs} />
      <CameraRig {...props} />
    </Canvas>
    <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {named.map((t, i) => (
        <span key={t.cell} ref={(el) => { labelRefs.current[i] = el }} className={`label3d ${t.kind}`} style={{ position: 'absolute', left: 0, top: 0, visibility: 'hidden' }}>{t.name}</span>
      ))}
    </div>
    </div>
  )
}

/** Moves the town-name elements to their towns' screen positions each frame. */
function LabelProjector({ model, refs }: { model: MapModel; refs: React.RefObject<(HTMLSpanElement | null)[]> }) {
  const anchors = useMemo(() => model.island.settlements.settlements
    .filter((t) => t.kind !== 'village')
    .map((t) => toWorld(model, t.cell, t.kind === 'capital' ? 24 : 16)), [model])
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    anchors.forEach((a, i) => {
      const el = refs.current[i]
      if (!el) return
      v.copy(a).project(camera)
      const visible = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1
      el.style.visibility = visible ? 'visible' : 'hidden'
      if (!visible) return
      const x = (v.x * 0.5 + 0.5) * size.width, y = (-v.y * 0.5 + 0.5) * size.height
      el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    })
  })
  return null
}

/** The island's relief: from the worker, or built here if missing. */
const reliefCache = new WeakMap<MapModel, Float32Array>()
function reliefOf(model: MapModel): Float32Array {
  let r = model.island.relief ?? reliefCache.get(model)
  if (!r) { r = buildHeightfield(model.island); reliefCache.set(model, r) }
  return r
}
const groundAt = (model: MapModel, x: number, y: number) => sampleRelief(reliefOf(model), model.island.mesh.width, x, y)

const toWorld = (model: MapModel, cell: number, lift = 0) => {
  const { mesh } = model.island
  const x = mesh.points[2 * cell], y = mesh.points[2 * cell + 1]
  return new THREE.Vector3(x - mesh.width / 2, groundAt(model, x, y) + lift, y - mesh.height / 2)
}

function Terrain({ model }: { model: MapModel }) {
  const { group, texture, material } = useMemo(() => {
    const texture = new THREE.CanvasTexture(renderTerrainTexture(model, QUALITY.texture))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 })
    const group = buildTerrain(reliefOf(model), material, { steps: QUALITY.steps, distances: QUALITY.distances, chunks: 8, size: model.island.mesh.width })
    return { group, texture, material }
  }, [model])
  useEffect(() => () => {
    group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    texture.dispose(); material.dispose()
  }, [group, texture, material])

  return (
    <>
      <primitive object={group} />
      {/* sea floor beyond the map, at the depth the terrain's edge reaches, so the edge never shows */}
      <mesh rotation-x={-Math.PI / 2} position-y={-SEA_DEPTH - 2.05} receiveShadow>
        <planeGeometry args={[6000, 6000]} />
        <meshStandardMaterial color={new THREE.Color(`rgb(${PALETTE.seaFar.join(',')})`)} roughness={1} />
      </mesh>
    </>
  )
}

/** Every tree symbol of the map as a small 3D tree: two instanced meshes, a few draw calls for thousands of trees. */
function Trees({ model }: { model: MapModel }) {
  const meshes = useMemo(() => {
    const { mesh } = model.island
    const trees = model.trees.filter((t) => QUALITY.denseTrees || !t.tier)
    const rng = rngFromSeed(`${model.island.seed}:trees3d`)
    const build = (kinds: number[], geo: THREE.BufferGeometry, colours: string[]) => {
      const list = trees.filter((t) => kinds.includes(t.kind))
      const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), Math.max(1, list.length))
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color()
      let k = 0
      for (const t of list) {
        const ground = groundAt(model, t.x, t.y)
        if (ground < 1) continue
        const s = t.size * 0.95
        p.set(t.x - mesh.width / 2, ground, t.y - mesh.height / 2)
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI * 2)
        sc.set(s, s * (0.85 + rng() * 0.3), s)
        inst.setMatrixAt(k, m.compose(p, q, sc))
        inst.setColorAt(k, c.set(colours[Math.floor(rng() * colours.length)]).offsetHSL(0, 0, (rng() - 0.5) * 0.06))
        k++
      }
      inst.count = k
      inst.castShadow = !LOW_END
      inst.receiveShadow = true
      return inst
    }
    // unit-sized shapes sitting on y = 0
    const cone = new THREE.ConeGeometry(0.42, 1.5, 6).translate(0, 0.75, 0)
    const blob = new THREE.IcosahedronGeometry(0.55, 1).scale(1, 0.9, 1).translate(0, 0.75, 0)
    return [
      build([TreeKind.Conifer], cone, ['#3f5a3c', '#4a6343', '#365236']),
      build([TreeKind.Broadleaf, TreeKind.Jungle], blob, ['#5f7a45', '#6d8a4c', '#56713f', '#7a8f4f']),
    ]
  }, [model])
  useEffect(() => () => meshes.forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose() }), [meshes])
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>
}

const waterVertex = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`
const waterFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSun;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  void main() {
    // ripples: a few travelling sine waves bend the surface normal
    vec2 p = vWorld.xz;
    float t = uTime;
    vec2 g = vec2(0.0);
    g += 0.035 * cos(dot(p, vec2(0.06, 0.02)) + t * 1.1) * vec2(0.06, 0.02);
    g += 0.030 * cos(dot(p, vec2(-0.03, 0.07)) + t * 1.4) * vec2(-0.03, 0.07);
    g += 0.020 * cos(dot(p, vec2(0.11, -0.09)) + t * 2.0) * vec2(0.11, -0.09);
    g += 0.012 * cos(dot(p, vec2(-0.19, -0.13)) + t * 2.7) * vec2(-0.19, -0.13);
    vec3 n = normalize(vec3(-g.x * 40.0, 1.0, -g.y * 40.0));
    vec3 v = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 4.0);
    vec3 col = mix(uShallow, uDeep, 0.35 + 0.65 * fresnel);
    float spec = pow(max(dot(reflect(-uSun, n), v), 0.0), 260.0);
    col += vec3(1.0, 0.96, 0.88) * spec * 0.45;
    gl_FragColor = vec4(col, 0.62 + 0.33 * fresnel);
    #include <fog_fragment>
  }
`

function Water() {
  const mat = useRef<THREE.ShaderMaterial>(null)
  const uniforms = useMemo(() => THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSun: { value: SUN },
      uShallow: { value: new THREE.Color('#7fa7a4') },
      uDeep: { value: new THREE.Color('#3f6b78') },
    },
  ]), [])
  useFrame((state) => { if (mat.current) mat.current.uniforms.uTime.value = state.clock.elapsedTime })
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0} renderOrder={1}>
      <planeGeometry args={[6000, 6000]} />
      <shaderMaterial ref={mat} vertexShader={waterVertex} fragmentShader={waterFragment} uniforms={uniforms} transparent fog depthWrite={false} />
    </mesh>
  )
}

/** Each settlement as a cluster of houses (a keep in the capital), all instanced. */
function Settlements({ model }: { model: MapModel }) {
  const meshes = useMemo(() => {
    const { mesh } = model.island
    const rng = rngFromSeed(`${model.island.seed}:houses`)
    const houses: { x: number; y: number; z: number; s: number; r: number; tall: number }[] = []
    for (const t of model.island.settlements.settlements) {
      const cx = mesh.points[2 * t.cell], cy = mesh.points[2 * t.cell + 1]
      const count = t.kind === 'capital' ? 16 : t.kind === 'town' ? 8 : 3
      const spread = t.kind === 'capital' ? 11 : t.kind === 'town' ? 7.5 : 4
      if (t.kind === 'capital') houses.push({ x: cx, y: cy, z: groundAt(model, cx, cy), s: 4.2, r: 0, tall: 2.2 })
      for (let h = 0; h < count; h++) {
        const a = rng() * Math.PI * 2, d = (0.35 + rng() * 0.65) * spread
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d
        const z = groundAt(model, x, y)
        if (z < 0.8) continue
        houses.push({ x, y, z, s: 1.6 + rng() * 1.2, r: rng() * Math.PI, tall: 1 })
      }
    }
    const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    const roof = new THREE.ConeGeometry(0.82, 0.7, 4).rotateY(Math.PI / 4).translate(0, 0.35, 0)
    const bodies = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ color: '#e9dfca', roughness: 0.9 }), houses.length)
    const roofs = new THREE.InstancedMesh(roof, new THREE.MeshStandardMaterial({ color: '#9b4f37', roughness: 0.8 }), houses.length)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    houses.forEach((h, i) => {
      q.setFromAxisAngle(up, h.r)
      const base = new THREE.Vector3(h.x - mesh.width / 2, h.z - 0.3, h.y - mesh.height / 2)
      bodies.setMatrixAt(i, m.compose(base, q, new THREE.Vector3(h.s, h.s * 0.8 * h.tall, h.s)))
      roofs.setMatrixAt(i, m.compose(base.clone().setY(base.y + h.s * 0.8 * h.tall), q, new THREE.Vector3(h.s, h.s, h.s)))
    })
    for (const im of [bodies, roofs]) { im.castShadow = true; im.receiveShadow = true }
    return [bodies, roofs]
  }, [model])
  useEffect(() => () => meshes.forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose() }), [meshes])
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>
}

/** Intro move, orbit controls and the fly-around path. */
function CameraRig({ model, flying, reducedMotion }: Scene3DProps) {
  const controls = useRef<OrbitControls | null>(null)
  const { camera, gl } = useThree()

  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement)
    c.enableDamping = true
    c.dampingFactor = 0.08
    c.minDistance = 60
    c.maxDistance = 1400
    c.maxPolarAngle = Math.PI * 0.46
    controls.current = c
    return () => { c.dispose(); controls.current = null }
  }, [camera, gl])
  useEffect(() => { if (controls.current) controls.current.enabled = !flying }, [flying])
  const intro = useRef({ t: reducedMotion ? 1 : 0 })
  const flyT = useRef(0)

  // Fly-around path: the largest coastline, pushed out to sea and raised.
  const path = useMemo(() => {
    const { mesh } = model.island
    const loop = [...model.coast].sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0]
    if (!loop) return null
    let cx = 0, cy = 0
    const n = loop.length / 2
    for (let i = 0; i < n; i++) { cx += loop[2 * i]; cy += loop[2 * i + 1] }
    cx /= n; cy /= n
    const pts: THREE.Vector3[] = []
    const step = Math.max(1, Math.floor(n / 48))
    for (let i = 0; i < n; i += step) {
      const x = loop[2 * i], y = loop[2 * i + 1]
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1
      pts.push(new THREE.Vector3(x + (dx / d) * 280 - mesh.width / 2, 240, y + (dy / d) * 280 - mesh.height / 2))
    }
    return { curve: new THREE.CatmullRomCurve3(pts, true, 'centripetal'), centre: new THREE.Vector3(cx - mesh.width / 2, 20, cy - mesh.height / 2) }
  }, [model])

  const start = useMemo(() => new THREE.Vector3(0, 1250, 0.01), [])
  const end = useMemo(() => new THREE.Vector3(0, 560, 780), [])
  useEffect(() => {
    intro.current.t = reducedMotion ? 1 : 0
    camera.position.copy(reducedMotion ? end : start)
    camera.lookAt(0, 0, 0)
  }, [model, camera, start, end, reducedMotion])

  useFrame((_, dt) => {
    const c = controls.current
    if (intro.current.t < 1) {
      intro.current.t = Math.min(1, intro.current.t + dt / 1.6)
      const t = intro.current.t
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 // ease in-out
      camera.position.lerpVectors(start, end, e)
      camera.lookAt(0, 0, 0)
      if (c) { c.target.set(0, 0, 0); c.update() }
      return
    }
    if (flying && path) {
      flyT.current = (flyT.current + dt / (reducedMotion ? 120 : 45)) % 1
      const pos = path.curve.getPointAt(flyT.current)
      const ahead = path.curve.getPointAt((flyT.current + 0.03) % 1)
      camera.position.copy(pos)
      const look = ahead.clone().lerp(path.centre, 0.55)
      look.y = 10
      camera.lookAt(look)
      if (c) c.target.copy(look)
      return
    }
    c?.update() // applies damping after the user lets go
  })

  return null
}
