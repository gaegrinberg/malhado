/* Adaptado de cihataykas/talktofit-3d-exercises, web/src/player/index.ts, commit
   8fc05f3660be8f147a9da154aa6e653af374ee83. MIT, Copyright (c) 2026 Mustafa
   Cihat Aykaş, licença em licencas/talktofit-3d-exercises.txt.
   Mudanças: sem OrbitControls (gira só na horizontal, sem zoom), sem corpo
   feminino e sem escolha de músculo; começa no quadro da miniatura; para com a
   página escondida ou o canvas fora da tela; só desenha quando algo mudou;
   dispose() devolve o contexto WebGL. */
import * as THREE from 'three'
import { Library, OfflineError, type Asset, type Framing, type Header } from './asset'
import { paintMuscles, paintSpot } from './paint'
import { Skin, type Weights } from './skin'

export interface Mistake {
  /** The form to show, for example "tempo". */
  id: string
  /** The part of the body to look at, for example "elbows". */
  region: string
}

export interface PlayerOptions {
  /** Address of the data folder. */
  data: string
  /** The graphics card took the canvas away (true) or gave it back (false). */
  onLost?: (lost: boolean) => void
}

/** This browser cannot draw in 3D. */
export class NoWebGLError extends Error {
  override name = 'NoWebGLError'
}

/**
 * Where in the movement the animation starts, from 0 to 1. The thumbnails show the
 * same moment, so the picture does not jump when the player takes its place.
 */
export const COVER = 0.25

const FOV = 6
const MUSCLE = 0xc8140c
const BAD = 0xf00c04
const STEEL = [0xd4dcde, 0xbac1c2]
/** More pixels than this cost battery and are not seen on a phone. */
const MOST_PIXELS = 2
const ease = (t: number) => t * t * (3 - 2 * t)
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

interface View {
  target: THREE.Vector3
  /** Around the body, and up from the floor. */
  turn: number
  tilt: number
  distance: number
}

interface Loaded {
  skin: Skin
  group: THREE.Group
  body: THREE.BufferGeometry
  props: [joint: number | null, object: THREE.Object3D][]
  parts: THREE.Mesh[]
  rigid: THREE.Mesh[]
}

/** Plays one exercise in a canvas. `dispose` gives the canvas back to the graphics card. */
export class ExercisePlayer {
  private readonly library: Library
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200)
  private readonly paint = {
    tint: { value: new THREE.Color() },
    bias: { value: 0 },
    gain: { value: 0 },
    most: { value: 0 },
  }
  /** Removes every listener and observer at once. */
  private readonly ending = new AbortController()
  private readonly size: ResizeObserver
  private readonly sight: IntersectionObserver
  private seen = true
  private lost = false
  private skinTexture: Promise<THREE.Texture> | null = null
  private loaded: Loaded | null = null
  private request: AbortController | null = null
  private raf = 0
  private last = 0
  private clock = 0
  private stale = false
  private running = true
  private weights: Weights = { good: 1 }
  private change: { from: Weights; to: string; time: number } | null = null
  private move: { from: View; to: View; time: number } | null = null
  private at: View = { target: new THREE.Vector3(), turn: 0, tilt: 0, distance: 1 }
  private opacity: number[] = []
  private mistake: Mistake | null = null
  speed = 1

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly options: PlayerOptions,
  ) {
    this.library = new Library(options.data.replace(/\/$/, ''))
    // Asked for here and not by three.js, which would write to the console before it fails.
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true, stencil: false })
    if (!context) throw new NoWebGLError()
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(MOST_PIXELS, devicePixelRatio))
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c3cf, 1.5))
    for (const [strength, ...at] of [[2.1, -2.5, 5, 3.5], [0.9, 2, 2, -3], [0.5, 1, 0, 2]]) {
      const light = new THREE.DirectionalLight(0xffffff, strength)
      light.position.set(at[0], at[1], at[2])
      this.scene.add(light)
    }
    this.size = new ResizeObserver(() => this.resize())
    this.size.observe(canvas)
    this.resize()
    this.sight = new IntersectionObserver(([entry]) => {
      this.seen = entry.isIntersecting
      this.wake()
    })
    this.sight.observe(canvas)
    this.listen()
  }

  get playing() {
    return this.running
  }

  get frames() {
    return this.loaded?.skin.frames ?? 0
  }

  /** `opacity` is the strength of each muscle of the clip, from 0 to 1. False if it was called off. */
  async load(id: string, opacity: number[] = []) {
    this.request?.abort()
    const request = (this.request = new AbortController())
    const clip = await this.library.clip(id, request.signal)
    const { rig, prop, stationary, pieces = [], rigid = [] } = clip.header
    const [bones, moving, fixed, texture, ...machine] = await Promise.all([
      this.library.rig(rig),
      prop ? this.library.equipment(prop) : null,
      stationary ? this.library.equipment(stationary) : null,
      this.texture(),
      ...[...pieces.map(([name]) => name), ...rigid].map((name) => this.library.equipment(name)),
    ])
    if (request.signal.aborted) return false
    const skin = new Skin(clip, bones)
    this.clear()

    const group = new THREE.Group()
    const body = new THREE.BufferGeometry()
    const count = skin.weld.length
    for (const [name, size] of [['position', 3], ['normal', 3], ['paint', 1]] as const) {
      body.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size))
    }
    body.setAttribute('uv', new THREE.BufferAttribute(bones.array('uv', Uint16Array), 2, true))
    body.setIndex(new THREE.BufferAttribute(skin.indices, 1))
    const figure = new THREE.Mesh(body, this.skinMaterial(texture))
    figure.frustumCulled = false
    group.add(figure)

    if (fixed) group.add(equipment(fixed))
    const props: Loaded['props'] = []
    if (moving) {
      const mesh = equipment(moving)
      const joints = skin.propJoints.length ? skin.propJoints : [null]
      joints.forEach((joint, i) => props.push([joint, i ? mesh.clone() : mesh]))
      group.add(...props.map(([, object]) => object))
    }
    const parts: THREE.Mesh[] = []
    for (const part of clip.header.parts ?? []) {
      const mesh = primitive(part)
      group.add(mesh)
      if (part.length === 4) parts.push(mesh)
      else stretch(mesh, part, 4)
    }
    machine.forEach((asset, i) => {
      const mesh = equipment(asset)
      if (i < pieces.length) place(mesh, pieces[i].slice(1) as number[], 0)
      group.add(mesh)
    })
    const turning = rigid.length ? (group.children.slice(-rigid.length) as THREE.Mesh[]) : []
    if (clip.header.water) group.add(surface(clip.header.water))
    if (clip.header.shadows && !clip.header.water) group.add(floor(clip.header.shadows))
    this.scene.add(group)
    this.loaded = { skin, group, body, props, parts, rigid: turning }

    this.clock = Math.round(COVER * skin.frames)
    this.last = 0
    this.weights = { good: 1 }
    this.change = this.move = this.mistake = null
    this.running = !still()
    this.opacity = opacity.map((o) => 0.8 * o)
    this.look(this.view(clip.header.camera))
    this.draw()
    this.repaint()
    this.render()
    this.wake()
    return true
  }

  play() {
    this.running = true
    this.wake()
  }

  pause() {
    this.running = false
  }

  /** Go to a moment of the movement, from 0 to 1, and draw it at once. */
  seek(moment: number) {
    if (!this.loaded) return
    this.clock = Math.round(moment * this.frames) % this.frames
    this.draw()
    this.render()
  }

  /**
   * Move to a mistake and mark its place, or go back to the good form with null.
   * Says whether the clip knows which place to mark.
   */
  compare(mistake: Mistake | null) {
    if (!this.loaded) return false
    const { skin } = this.loaded
    const place = mistake?.id !== this.mistake?.id
    this.mistake = mistake
    const to = mistake?.id ?? 'good'
    // Paused at a moment where both forms look the same, the mistake would not be seen.
    if (mistake && !this.running) this.clock = this.worst(mistake.id)
    if (still()) {
      this.change = null
      this.weights = { [to]: 1 }
    } else {
      this.change = this.weights[to] === 1 ? null : { from: { ...this.weights }, to, time: 0 }
    }
    if (place) {
      const view = this.view((mistake && skin.clip.header.guides?.[mistake.id]) || skin.clip.header.camera)
      if (still()) this.look(view)
      else this.move = { from: this.at, to: view, time: 0 }
    }
    this.draw()
    const marked = this.repaint()
    this.wake()
    return marked
  }

  dispose() {
    this.request?.abort()
    this.ending.abort()
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.size.disconnect()
    this.sight.disconnect()
    this.renderer.dispose()
    // Takes everything on the graphics card with it. Without this the browser keeps the context
    // until the canvas is collected, and a page may only have a few of them.
    this.renderer.forceContextLoss()
  }

  private clear() {
    if (!this.loaded) return
    this.scene.remove(this.loaded.group)
    this.loaded.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      object.geometry.dispose()
      for (const material of [object.material].flat() as THREE.Material[]) {
        if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose()
        material.dispose()
      }
    })
    this.loaded = null
  }

  private texture() {
    this.skinTexture ??= new THREE.TextureLoader().loadAsync(this.library.skin).then(
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace
        // The rigs count v from the top of the picture.
        texture.flipY = false
        texture.needsUpdate = true
        texture.anisotropy = 4
        return texture
      },
      () => {
        this.skinTexture = null
        throw new OfflineError(this.library.skin)
      },
    )
    return this.skinTexture
  }

  private skinMaterial(map: THREE.Texture) {
    const material = new THREE.MeshStandardMaterial({ map, color: 0xcad5e1, roughness: 0.6, side: THREE.DoubleSide })
    material.onBeforeCompile = (shader) => {
      for (const [name, uniform] of Object.entries(this.paint)) shader.uniforms['paint_' + name] = uniform
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float paint;\nvarying float vPaint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vPaint;\nuniform vec3 paint_tint;\nuniform float paint_bias, paint_gain, paint_most;',
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float mark = smoothstep(0.0, 1.0, clamp(paint_bias + vPaint * paint_gain, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, paint_tint, paint_most * mark);`,
        )
    }
    return material
  }

  /** Paints the marked place of a mistake, or the working muscles. True if a place was marked. */
  private repaint() {
    if (!this.loaded) return false
    const { skin, body } = this.loaded
    const radius = this.mistake && skin.clip.header.guides?.[this.mistake.id]?.radius
    const spot = this.mistake && radius ? paintSpot(skin, this.mistake.region, radius) : null
    const weights = spot ?? paintMuscles(skin, this.opacity)
    const { tint, bias, gain, most } = this.paint
    tint.value.set(spot ? BAD : MUSCLE)
    most.value = 0.9
    bias.value = 0
    gain.value = spot ? 1.2 : 1
    const paint = body.getAttribute('paint') as THREE.BufferAttribute
    skin.weld.forEach((id, i) => paint.setX(i, weights[id]))
    paint.needsUpdate = true
    this.stale = true
    return Boolean(spot)
  }

  /** The frame where a mistake is furthest from the good form. */
  private worst(id: string) {
    const { skin } = this.loaded!
    let [best, far] = [Math.floor(this.clock), 0.01]
    for (let k = 0; k < 16; k++) {
      const frame = Math.round((k * this.frames) / 16)
      skin.pose(frame, { good: 1 })
      const good = skin.points.slice()
      skin.pose(frame, { [id]: 1 })
      for (let i = 0; i < good.length; i += 60) {
        const d = Math.hypot(good[i] - skin.points[i], good[i + 1] - skin.points[i + 1], good[i + 2] - skin.points[i + 2])
        if (d > far) [best, far] = [frame, d]
      }
    }
    return best
  }

  /** In slow motion there is a pose between every two frames. */
  private get moment() {
    return this.speed < 1 ? Math.floor(2 * this.clock) / 2 : Math.floor(this.clock)
  }

  private draw() {
    if (!this.loaded) return
    const { skin, body, props, parts, rigid } = this.loaded
    skin.pose(this.moment, this.weights)
    const position = body.getAttribute('position').array as Float32Array
    const normal = body.getAttribute('normal').array as Float32Array
    for (let i = 0; i < skin.weld.length; i++) {
      const k = 3 * skin.weld[i]
      for (let c = 0; c < 3; c++) {
        position[3 * i + c] = skin.points[k + c]
        normal[3 * i + c] = skin.normals[k + c]
      }
    }
    body.getAttribute('position').needsUpdate = true
    body.getAttribute('normal').needsUpdate = true
    for (const [joint, object] of props) {
      if (joint === null) object.position.copy(skin.bar)
      else skin.hold(joint, object.position, object.quaternion)
    }
    parts.forEach((part, i) => stretch(part, skin.ends, 6 * i))
    rigid.forEach((part, i) => place(part, skin.places, 7 * i))
    this.stale = true
  }

  private render() {
    if (this.lost) return
    this.renderer.render(this.scene, this.camera)
    this.stale = false
  }

  /** Nothing runs while the page is hidden or the canvas is scrolled away. */
  private wake() {
    if (document.hidden || !this.seen || this.lost || this.ending.signal.aborted) return
    this.raf ||= requestAnimationFrame((time) => this.tick(time))
  }

  private tick(time: number) {
    this.raf = 0
    // A page in the background must not jump ahead when it comes back.
    const dt = Math.min(1 / 12, this.last ? (time - this.last) / 1000 : 0)
    this.last = time
    if (this.loaded) {
      let moved = false
      if (this.change) {
        const change = this.change
        change.time += dt
        const t = Math.min(1, change.time / 0.6)
        this.weights = Object.fromEntries(Object.entries(change.from).map(([k, w]) => [k, w * (1 - ease(t))]))
        this.weights[change.to] = (this.weights[change.to] ?? 0) + ease(t)
        if (t === 1) {
          this.weights = { [change.to]: 1 }
          this.change = null
        }
        moved = true
      }
      if (this.move) {
        const { from, to } = this.move
        this.move.time += dt
        const t = ease(Math.min(1, this.move.time / 0.44))
        // The short way around.
        const around = Math.atan2(Math.sin(to.turn - from.turn), Math.cos(to.turn - from.turn))
        this.look({
          target: from.target.clone().lerp(to.target, t),
          turn: from.turn + around * t,
          tilt: from.tilt + (to.tilt - from.tilt) * t,
          distance: from.distance + (to.distance - from.distance) * t,
        })
        if (t === 1) this.move = null
      }
      if (this.running) {
        const before = this.moment
        const rush = this.loaded.skin.rushes ? (this.weights.tempo ?? 0) : 0
        this.clock = (this.clock + dt * (this.loaded.skin.clip.header.fps ?? 30) * this.speed * (1 + rush)) % this.frames
        moved ||= before !== this.moment
      }
      if (moved) this.draw()
    }
    // The clips have 30 frames a second. A faster screen does not draw the same one twice.
    if (this.stale) this.render()
    if (this.loaded && (this.running || this.change || this.move)) this.wake()
    // The next start counts from its own first frame.
    if (!this.raf) this.last = 0
  }

  private view({ center, from, height, width }: Framing): View {
    const [x, y, z] = from
    const tall = Math.max(height, width / this.camera.aspect)
    return {
      target: new THREE.Vector3(...center),
      turn: Math.atan2(x, z),
      tilt: Math.atan2(y, Math.hypot(x, z)),
      distance: tall / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))),
    }
  }

  private look(view: View) {
    this.at = view
    const { target, turn, tilt, distance } = view
    const flat = distance * Math.cos(tilt)
    this.camera.position.set(
      target.x + flat * Math.sin(turn),
      target.y + distance * Math.sin(tilt),
      target.z + flat * Math.cos(turn),
    )
    this.camera.lookAt(target)
    this.stale = true
  }

  /** Only sideways: up and down belongs to the page, which scrolls. */
  private spin(by: number) {
    this.move = null
    this.look({ ...this.at, turn: this.at.turn + by })
    this.wake()
  }

  private listen() {
    const { canvas } = this
    const { signal } = this.ending
    let x: number | null = null
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button) return
      x = e.clientX
      canvas.setPointerCapture(e.pointerId)
    }, { signal })
    canvas.addEventListener('pointermove', (e) => {
      if (x === null || !e.isPrimary) return
      this.spin((-2 * Math.PI * (e.clientX - x)) / canvas.clientWidth)
      x = e.clientX
    }, { signal })
    // The browser cancels the pointer when it takes the finger for scrolling.
    for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => (x = null), { signal })
    canvas.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      this.spin(((e.key === 'ArrowLeft' ? 1 : -1) * Math.PI) / 12)
    }, { signal })
    document.addEventListener('visibilitychange', () => {
      this.last = 0
      this.wake()
    }, { signal })
    canvas.addEventListener('webglcontextlost', () => {
      this.lost = true
      this.options.onLost?.(true)
    }, { signal })
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false
      this.stale = true
      this.options.onLost?.(false)
      this.wake()
    }, { signal })
  }

  private resize() {
    const { clientWidth, clientHeight } = this.canvas
    if (!clientWidth || !clientHeight) return
    this.renderer.setSize(clientWidth, clientHeight, false)
    this.camera.aspect = clientWidth / clientHeight
    this.camera.updateProjectionMatrix()
    const header = this.loaded?.skin.clip.header
    if (header) {
      this.move = null
      const guide = this.mistake && header.guides?.[this.mistake.id]
      this.look({ ...this.view(guide || header.camera), turn: this.at.turn })
    }
    // A new size empties the canvas, so it is drawn again before the browser shows it.
    this.render()
  }
}

function equipment(asset: Asset<Header>) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(asset.floats('positions'), 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(asset.floats('normals'), 3))
  geometry.setIndex(new THREE.BufferAttribute(asset.array('indices', Uint16Array), 1))
  let start = 0
  const materials = asset.header.colors.map((color, i) => {
    geometry.addGroup(start, asset.header.counts[i], i)
    start += asset.header.counts[i]
    return new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide })
  })
  return new THREE.Mesh(geometry, materials)
}

/** Benches, bands and machines are made of cylinders, boxes and balls. */
function primitive([shape, width, depth, color]: number[]) {
  const geometry =
    shape === 0 ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24) : shape === 1 ? new THREE.BoxGeometry() : new THREE.SphereGeometry(0.5, 24, 16)
  const roughness = STEEL.includes(color) ? 0.35 : 0.72
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness }))
  mesh.scale.set(width, 1, depth)
  return mesh
}

const up = new THREE.Vector3(0, 1, 0)
const head = new THREE.Vector3()
const tail = new THREE.Vector3()

function stretch(mesh: THREE.Mesh, ends: ArrayLike<number>, at: number) {
  tail.set(ends[at], ends[at + 1], ends[at + 2])
  head.set(ends[at + 3], ends[at + 4], ends[at + 5])
  const length = tail.distanceTo(head)
  mesh.visible = length > 0.0001
  if (!mesh.visible) return
  mesh.position.lerpVectors(tail, head, 0.5)
  mesh.scale.y = length
  mesh.quaternion.setFromUnitVectors(up, head.sub(tail).divideScalar(length))
}

function place(mesh: THREE.Mesh, at: ArrayLike<number>, i: number) {
  mesh.position.set(at[i], at[i + 1], at[i + 2])
  mesh.quaternion.set(at[i + 3], at[i + 4], at[i + 5], at[i + 6]).normalize()
}

/** The surface of a pool: see-through, so the body stays visible above and below it. */
function surface(height: number) {
  const water = new THREE.MeshStandardMaterial({ color: 0x4aa3d8, roughness: 0.15, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.3), water)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = height
  mesh.renderOrder = 5
  return mesh
}

function floor(spots: [number, number, number, number][]) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')!
  for (const [x, z, radius, opacity] of spots) {
    const [cx, cy, r] = [(x + 1.25) * 204.8, (z + 1.25) * 204.8, radius * 204.8]
    const fade = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    fade.addColorStop(0, `rgba(0, 0, 0, ${opacity})`)
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, 512, 512)
  }
  const map = new THREE.CanvasTexture(canvas)
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 2.5),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  )
  mesh.rotation.x = -Math.PI / 2
  return mesh
}
