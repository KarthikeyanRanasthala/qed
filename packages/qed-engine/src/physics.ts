// Shared between the prover and the browser. Integer frames, px/frame, degrees.
// The quarter-wave constants are shipped, never regenerated at runtime.
export const W = 384,
  H = 448,
  FPS = 60,
  FRAMES = 1200,
  CELL = 4,
  COLS = 96,
  ROWS = 112
export const playerRadius = 3,
  maxSpeed = 4,
  START: Point = Object.freeze([194, 386])
export const MAX_ALIVE = 800,
  MAX_TOTAL = 6000
const quarter = Object.freeze([
  0, 0.0174524064, 0.0348994967, 0.0523359562, 0.0697564737, 0.0871557427, 0.1045284633, 0.1218693434,
  0.139173101, 0.156434465, 0.1736481777, 0.1908089954, 0.2079116908, 0.2249510543, 0.2419218956,
  0.2588190451, 0.2756373558, 0.2923717047, 0.3090169944, 0.3255681545, 0.3420201433, 0.3583679495,
  0.3746065934, 0.3907311285, 0.4067366431, 0.4226182617, 0.4383711468, 0.4539904997, 0.4694715628,
  0.4848096202, 0.5, 0.5150380749, 0.5299192642, 0.544639035, 0.5591929035, 0.5735764364, 0.5877852523,
  0.6018150232, 0.6156614753, 0.629320391, 0.6427876097, 0.656059029, 0.6691306064, 0.6819983601,
  0.6946583705, 0.7071067812, 0.7193398003, 0.7313537016, 0.7431448255, 0.7547095802, 0.7660444431,
  0.7771459615, 0.7880107536, 0.79863551, 0.8090169944, 0.8191520443, 0.8290375726, 0.8386705679,
  0.8480480962, 0.8571673007, 0.8660254038, 0.8746197071, 0.8829475929, 0.8910065242, 0.8987940463,
  0.906307787, 0.9135454576, 0.9205048535, 0.9271838546, 0.9335804265, 0.9396926208, 0.9455185756,
  0.9510565163, 0.956304756, 0.9612616959, 0.9659258263, 0.9702957263, 0.9743700648, 0.9781476007,
  0.9816271834, 0.984807753, 0.9876883406, 0.9902680687, 0.9925461516, 0.9945218954, 0.9961946981,
  0.9975640503, 0.9986295348, 0.999390827, 0.9998476952, 1,
])
export function sin(deg: number) {
  const d = ((Math.round(deg) % 360) + 360) % 360
  return (d > 180 ? -1 : 1) * quarter[d <= 90 ? d : d <= 180 ? 180 - d : d <= 270 ? d - 180 : 360 - d]
}
export const cos = (deg: number) => sin(deg + 90)

export type Point = readonly [number, number]
export const primitives = [
  'ring',
  'spiral',
  'curtain',
  'fan',
  'cross',
  'rain',
  'petal',
  'orbit',
] as const
export type Primitive = (typeof primitives)[number]
export const kinds = ['crystal', 'needle', 'crescent', 'orb'] as const
export type Kind = (typeof kinds)[number]
export type Color = 'rose' | 'amber'

export interface Bullet {
  readonly birth: number
  readonly life: number
  readonly x: number
  readonly y: number
  readonly vx: number
  readonly vy: number
  readonly r: number
  readonly primitive: Primitive
  readonly kind: Kind
  readonly color: Color
  /** Launch angle (degrees clockwise from +x) and visual rotation (degrees/tick). */
  readonly angle: number
  readonly spin: number
  /** Index of the source part, for the engraved listing and volley audio. */
  readonly part: number
}

export interface LiveBullet {
  readonly bullet: Bullet
  readonly id: number
  x: number
  y: number
  rotation: number
}

export function range(v: number, min: number, max: number, name: string, integer = false) {
  if (!Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v)))
    throw new RangeError(`${name} must be ${integer ? 'an integer ' : ''}in [${min}, ${max}]`)
  return v
}

export function move([x, y]: Point, dx: number, dy: number, speed = maxSpeed): Point {
  range(speed, 0, maxSpeed, 'speed')
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('invalid input')
  const scale = Math.min(1, speed / (Math.sqrt(dx * dx + dy * dy) || 1))
  const clamp = (v: number, size: number) => Math.min(size - playerRadius, Math.max(playerRadius, v))
  return [clamp(x + dx * scale, W), clamp(y + dy * scale, H)]
}

export function validateTimeline(events: readonly Bullet[]) {
  range(events.length, 1, MAX_TOTAL, 'total bullets', true)
  let previous = 0
  for (const b of events) {
    previous = range(b.birth, previous, FRAMES - 1, 'birth', true)
    range(b.life, 1, FRAMES, 'life', true)
    range(b.x, -W, 2 * W, 'x')
    range(b.y, -H, 2 * H, 'y')
    range(b.r, 1, 12, 'radius')
    range(b.vx, -9, 9, 'vx')
    range(b.vy, -9, 9, 'vy')
    range(b.vx * b.vx + b.vy * b.vy, 0, 81.00000002, 'squared speed')
    range(b.part, 0, 15, 'part', true)
    range(b.angle, 0, 359, 'angle', true)
    range(b.spin, -36, 36, 'spin')
    if (
      !kinds.includes(b.kind) ||
      !primitives.includes(b.primitive) ||
      !['rose', 'amber'].includes(b.color)
    )
      throw new Error('invalid render metadata')
  }
}

/** Returns a seekable cursor. Live views are reused until the next call. */
export function world(events: readonly Bullet[]) {
  validateTimeline(events)
  let next = 0,
    last = -1
  const live: LiveBullet[] = []
  return (frame: number): readonly LiveBullet[] => {
    range(frame, 0, FRAMES - 1, 'frame', true)
    if (frame < last) {
      next = 0
      live.length = 0
    }
    last = frame
    while (next < events.length && events[next].birth <= frame) {
      live.push({ bullet: events[next], id: next, x: 0, y: 0, rotation: 0 })
      next++
    }
    let write = 0
    for (const p of live) {
      const b = p.bullet,
        age = frame - b.birth
      if (age >= b.life) continue
      const x = b.x + age * b.vx,
        y = b.y + age * b.vy
      if (
        (x < -b.r && b.vx <= 0) ||
        (x > W + b.r && b.vx >= 0) ||
        (y < -b.r && b.vy <= 0) ||
        (y > H + b.r && b.vy >= 0)
      )
        continue
      p.x = x
      p.y = y
      p.rotation = b.angle + age * b.spin
      live[write++] = p
    }
    if (write > MAX_ALIVE) throw new Error(`live bullet limit at frame ${frame}`)
    live.length = write
    return live
  }
}

/** Signed edge distance in pixels. Tangency counts as a hit. */
export function clearance([x, y]: Point, live: readonly LiveBullet[]) {
  let min = Infinity
  for (const p of live) {
    const dx = x - p.x,
      dy = y - p.y
    min = Math.min(min, Math.sqrt(dx * dx + dy * dy) - (p.bullet.r + playerRadius))
  }
  return min
}

export type Replay =
  | { ok: true; margin: number; closest: number }
  | { ok: false; reason: 'length' | 'illegal movement' | 'collision'; frame: number }

export function replay(events: readonly Bullet[], path: readonly Point[]): Replay {
  if (!Array.isArray(path) || path.length !== FRAMES) return { ok: false, reason: 'length', frame: 0 }
  const at = world(events)
  let margin = Infinity,
    closest = -1,
    prev = START
  for (let t = 0; t < FRAMES; t++) {
    const p: Point = path[t]
    if (!Array.isArray(p as unknown) || p.length !== 2)
      return { ok: false, reason: 'illegal movement', frame: t }
    const [x, y] = p,
      dx = x - prev[0],
      dy = y - prev[1]
    // The tolerance absorbs floating point rounding in normalized diagonal motion.
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < playerRadius ||
      y < playerRadius ||
      x > W - playerRadius ||
      y > H - playerRadius ||
      (t === 0 ? x !== START[0] || y !== START[1] : dx * dx + dy * dy > maxSpeed ** 2 + 1e-9)
    )
      return { ok: false, reason: 'illegal movement', frame: t }
    const gap = clearance(p, at(t))
    if (gap <= 0) return { ok: false, reason: 'collision', frame: t }
    if (gap < margin) {
      margin = gap
      closest = t
    }
    prev = p
  }
  return { ok: true, margin, closest }
}
