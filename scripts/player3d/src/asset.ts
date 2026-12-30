/* Adaptado de cihataykas/talktofit-3d-exercises, web/src/player/asset.ts, commit
   8fc05f3660be8f147a9da154aa6e653af374ee83. MIT, Copyright (c) 2026 Mustafa
   Cihat Aykaş, licença em licencas/talktofit-3d-exercises.txt.
   Mudanças: só o corpo masculino, e arquivo que não chegou tem erro próprio. */
/** Reads the files described in docs/FORMAT.md. */

export type Vec3 = [number, number, number]

export interface Framing {
  center: Vec3
  from: Vec3
  height: number
  width: number
  radius?: number
}

export interface Header {
  layout: Record<string, [offset: number, bytes: number]>
  counts: number[]
  colors: number[]
}

export interface ClipHeader extends Header {
  rig: string
  rigHash: string
  fps: number
  steps: number[][]
  paths: Record<string, string>
  offsets?: string[]
  timings?: Record<string, string>
  overheadSwitch?: string
  prop?: string
  propJoints?: string[]
  stationary?: string
  /** Machines that stand still: name, position, and turn as a quaternion. */
  pieces?: [string, number, number, number, number, number, number, number][]
  /** Machine parts that move as they are. Their places are in the section `<path>Rigid`. */
  rigid?: string[]
  parts?: number[][]
  /** Height of a water surface. */
  water?: number
  shadows?: [number, number, number, number][]
  bounds?: [Vec3, Vec3]
  camera: Framing
  guides?: Record<string, Framing>
}

export interface RigHeader extends Header {
  joints: string[]
}

type Numbers = Float32Array | Uint16Array | Uint8Array
type Maker<T extends Numbers> = {
  new (buffer: ArrayBuffer, offset: number, length: number): T
  BYTES_PER_ELEMENT: number
}

export class Asset<H extends Header = Header> {
  constructor(
    readonly header: H,
    private readonly bytes: ArrayBuffer,
    private readonly start = 0,
  ) {}

  has(key: string) {
    return key in this.header.layout
  }

  array<T extends Numbers>(key: string, Type: Maker<T>): T {
    const span = this.header.layout[key]
    if (!span) throw new Error(`Missing section "${key}"`)
    const [offset, size] = span
    const from = this.start + offset
    if (offset < 0 || from + size > this.bytes.byteLength || size % Type.BYTES_PER_ELEMENT) {
      throw new Error(`Damaged section "${key}"`)
    }
    return new Type(this.bytes, from, size / Type.BYTES_PER_ELEMENT)
  }

  floats(key: string) {
    return this.array(key, Float32Array)
  }
}

/** A clip is one file: "TTF1", the payload offset, a JSON header, the payload. */
export function readClip(bytes: ArrayBuffer): Asset<ClipHeader> {
  const view = new DataView(bytes)
  if (bytes.byteLength < 16 || view.getUint32(0) !== 0x54544631) throw new Error('Not a TTF1 clip')
  const start = view.getUint32(4, true)
  if (start < 16 || start % 16 || start >= bytes.byteLength) throw new Error('Damaged TTF1 clip')
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, start - 8))) as ClipHeader
  return new Asset(header, bytes, start)
}

/** A file that did not arrive, as opposed to a file that is damaged or does not exist. */
export class OfflineError extends Error {
  override name = 'OfflineError'
}

async function get(url: string, signal?: AbortSignal) {
  let response: Response
  try {
    response = await fetch(url, { signal })
    if (response.ok) return await response.arrayBuffer()
  } catch (error) {
    throw signal?.aborted ? error : new OfflineError(url)
  }
  throw new Error(`${response.status} for ${url}`)
}

/** Fetches clips, and keeps the rigs and equipment of the player that owns it. */
export class Library {
  private readonly shared = new Map<string, Promise<Asset>>()

  constructor(readonly base: string) {}

  async clip(id: string, signal?: AbortSignal) {
    return readClip(await get(`${this.base}/clips/${id}-male.bin`, signal))
  }

  rig(name: string) {
    return this.pair('rigs', name) as Promise<Asset<RigHeader>>
  }

  equipment(name: string) {
    return this.pair('equipment', name)
  }

  get skin() {
    return `${this.base}/skins/male.jpg`
  }

  private pair(folder: string, name: string) {
    const path = `${this.base}/${folder}/${name}`
    let asset = this.shared.get(path)
    if (!asset) {
      asset = Promise.all([get(`${path}.json`), get(`${path}.bin`)]).then(
        ([header, bytes]) => new Asset(JSON.parse(new TextDecoder().decode(header)) as Header, bytes),
      )
      // A failed download may be tried again.
      asset.catch(() => this.shared.delete(path))
      this.shared.set(path, asset)
    }
    return asset
  }
}
