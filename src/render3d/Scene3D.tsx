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
import type { MapModel } from '../render2d/model'
import { buildHeightfield, cellHeight, SEA_DEPTH } from './heightfield'
import { PALETTE } from '../render2d/model'

const GRID = 257
// Phones and small machines get a lighter scene: fewer pixels, smaller shadow and colour maps.
const nav = navigator as Navigator & { deviceMemory?: number }
const LOW_END = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4
const QUALITY = LOW_END ? { dpr: [1, 1.5] as [number, number], shadow: 1024, texture: 1024 } : { dpr: [1, 2] as [number, number], shadow: 2048, texture: 2048 }
const SKY = '#cfd9d6'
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
      <fog attach="fog" args={[SKY, 900, 2600]} />
      <hemisphereLight args={['#f4efe2', '#6b7d68', 0.9]} />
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
      <Towns model={props.model} />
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

const toWorld = (model: MapModel, cell: number, lift = 0) => {
  const { mesh } = model.island
  return new THREE.Vector3(mesh.points[2 * cell] - mesh.width / 2, cellHeight(model.island, cell) + lift, mesh.points[2 * cell + 1] - mesh.height / 2)
}

function Terrain({ model }: { model: MapModel }) {
  const { geometry, texture } = useMemo(() => {
    const { mesh } = model.island
    const heights = buildHeightfield(model.island, GRID)
    const pos = new Float32Array(GRID * GRID * 3)
    const uv = new Float32Array(GRID * GRID * 2)
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i
        pos[3 * k] = (i / (GRID - 1)) * mesh.width - mesh.width / 2
        pos[3 * k + 1] = heights[k]
        pos[3 * k + 2] = (j / (GRID - 1)) * mesh.height - mesh.height / 2
        uv[2 * k] = i / (GRID - 1)
        uv[2 * k + 1] = 1 - j / (GRID - 1) // canvas row 0 is the north edge
      }
    }
    const index = new Uint32Array((GRID - 1) * (GRID - 1) * 6)
    let n = 0
    for (let j = 0; j < GRID - 1; j++) {
      for (let i = 0; i < GRID - 1; i++) {
        const a = j * GRID + i, b = a + 1, c = a + GRID, d = c + 1
        index.set([a, c, b, b, c, d], n); n += 6
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.setIndex(new THREE.BufferAttribute(index, 1))
    geometry.computeVertexNormals()
    const texture = new THREE.CanvasTexture(renderTerrainTexture(model, QUALITY.texture))
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    return { geometry, texture }
  }, [model])
  useEffect(() => () => { geometry.dispose(); texture.dispose() }, [geometry, texture])

  return (
    <>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial map={texture} roughness={0.95} metalness={0} />
      </mesh>
      {/* sea floor beyond the map, at the depth the terrain's edge reaches, so the edge never shows */}
      <mesh rotation-x={-Math.PI / 2} position-y={-SEA_DEPTH - 2.05} receiveShadow>
        <planeGeometry args={[6000, 6000]} />
        <meshStandardMaterial color={new THREE.Color(`rgb(${PALETTE.seaFar.join(',')})`)} roughness={1} />
      </mesh>
    </>
  )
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

function Towns({ model }: { model: MapModel }) {
  const towns = model.island.settlements.settlements
  return (
    <group>
      {towns.map((t) => {
        const p = toWorld(model, t.cell)
        const s = t.kind === 'capital' ? 1.8 : t.kind === 'town' ? 1.25 : 0.8
        return (
          <group key={t.cell} position={p} scale={s}>
            <mesh castShadow position-y={2.5}>
              <boxGeometry args={[5, 5, 5]} />
              <meshStandardMaterial color="#efe6d2" roughness={0.9} />
            </mesh>
            <mesh castShadow position-y={6.5} rotation-y={Math.PI / 4}>
              <coneGeometry args={[4.4, 3.5, 4]} />
              <meshStandardMaterial color="#9b4f37" roughness={0.8} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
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
