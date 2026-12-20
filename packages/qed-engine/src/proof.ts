import {
  W,
  H,
  world,
  move,
  replay,
  clearance,
  FRAMES,
  START,
  ROWS,
  COLS,
  FPS,
  maxSpeed,
  playerRadius,
  CELL,
  type Point,
  type Bullet,
} from './physics.js'

export const IDLE_DEADLINE = 6 * FPS
const stride = COLS / 32,
  words = stride * ROWS
const pop = (x: number) => {
  x -= (x >>> 1) & 0x55555555
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
}
function raster(events: readonly Bullet[]) {
  const safe = new Uint32Array(FRAMES * words).fill(0xffffffff)
  const at = world(events),
    danger = new Float64Array(16)
  let idleHit: number | null = null
  let peak = 0,
    peakFrame = 0
  for (let t = 0; t < FRAMES; t++) {
    const off = t * words,
      live = at(t)
    if (idleHit === null && clearance(START, live) <= 0) idleHit = t
    if (live.length > peak) {
      peak = live.length
      peakFrame = t
    }
    for (const p of live) {
      const R = p.bullet.r + playerRadius + maxSpeed
      // Test end points by squared distance. Rounding a sqrt exactly at a
      // cell boundary can otherwise add or drop a tangent cell.
      const y0 = Math.max(0, Math.floor((p.y - R - 2) / CELL))
      const y1 = Math.min(ROWS - 1, Math.ceil((p.y + R - 2) / CELL))
      const left = Math.max(0, Math.floor((p.x - R - 2) / CELL))
      const right = Math.min(COLS - 1, Math.ceil((p.x + R - 2) / CELL))
      for (let y = y0; y <= y1; y++) {
        const dy2 = (y * CELL + 2 - p.y) ** 2
        if (dy2 > R * R) continue
        let lo = left,
          hi = right
        while (lo <= hi && (lo * CELL + 2 - p.x) ** 2 + dy2 > R * R) lo++
        while (lo <= hi && (hi * CELL + 2 - p.x) ** 2 + dy2 > R * R) hi--
        if (lo > hi) continue
        const i = off + y * stride + (lo >>> 5),
          j = off + y * stride + (hi >>> 5)
        const a = -1 << (lo & 31),
          b = 0xffffffff >>> (31 - (hi & 31))
        if (i === j) safe[i] &= ~(a & b)
        else {
          safe[i] &= ~a
          safe[j] &= ~b
        }
      }
    }
    // Count unique inflated hits before excluding the border for player bounds.
    for (let y = 0; y < ROWS; y++) {
      const i = off + y * stride,
        region = ((y / 28) | 0) * 4,
        a = ~safe[i],
        b = ~safe[i + 1],
        c = ~safe[i + 2]
      danger[region] += pop(a & 0xffffff)
      danger[region + 1] += pop((a >>> 24) | ((b & 65535) << 8))
      danger[region + 2] += pop((b >>> 16) | ((c & 255) << 16))
      danger[region + 3] += pop(c >>> 8)
      safe[i] &= 0xfffffffe
      safe[i + 2] &= 0x7fffffff
    }
    safe.fill(0, off, off + 3)
    safe.fill(0, off + words - 3, off + words)
  }
  const regions = Array.from(danger, (v) => v / (24 * 28 * FRAMES))
  return { safe, dangerVec: [...regions, ...probeRisk(safe)], peak, peakFrame, idleHit }
}
// Cardinal neighbours and holding still. No diagonals or row wrap.
function step(dest: Uint32Array, d: number, mask: Uint32Array, m: number, src: Uint32Array, s: number) {
  let cells = 0
  for (let k = stride; k < words - stride; k += stride) {
    const j = s + k,
      i = d + k,
      h = m + k,
      a = src[j],
      b = src[j + 1],
      c = src[j + 2]
    // Top and bottom rows are always masked off.
    const x = mask[h] & (a | (a << 1) | (a >>> 1) | (b << 31) | src[j - 3] | src[j + 3])
    const y = mask[h + 1] & (b | (b << 1) | (b >>> 1) | (c << 31) | (a >>> 31) | src[j - 2] | src[j + 4])
    const z = mask[h + 2] & (c | (c << 1) | (c >>> 1) | (b >>> 31) | src[j - 1] | src[j + 5])
    dest[i] = x
    dest[i + 1] = y
    dest[i + 2] = z
    cells += pop(x) + pop(y) + pop(z)
  }
  return cells
}
export const inside = (a: Uint32Array, t: number, x: number, y: number) =>
  t >= 0 &&
  t < FRAMES &&
  x >= 0 &&
  x < COLS &&
  y >= 0 &&
  y < ROWS &&
  !!(a[t * words + y * stride + (x >>> 5)] & (1 << (x & 31)))
const [sx, sy] = START.map((v) => Math.floor(v / CELL))
function counterexample(safe: Uint32Array) {
  let a = new Uint32Array(words),
    b = new Uint32Array(words)
  a[sy * stride + (sx >>> 5)] = 1 << (sx & 31)
  for (let t = 0; t < FRAMES; t++) {
    if (t === 0 ? !inside(safe, 0, sx, sy) : !step(b, 0, safe, t * words, a, 0)) {
      if (!t) return { frame: 0, last: null }
      const cells: Point[] = []
      for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLS; x++) if (inside(a, 0, x, y)) cells.push([x * 4 + 2, y * 4 + 2])
      const xs = cells.map((v) => v[0]),
        ys = cells.map((v) => v[1])
      return {
        frame: t,
        last: {
          frame: t - 1,
          count: cells.length,
          bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          sample: cells[Math.floor(cells.length / 2)],
        },
      }
    }
    if (t) [a, b] = [b, a]
  }
  throw Error('forward and backward reachability disagree')
}
const stencil = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
// Prefer a route away from the HUD and arena
// edges. Restrict only the search for a witness; display the unmodified river.
function insetRiver(river: Uint32Array, n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 15) throw Error('invalid inset')
  const inner = river.slice()
  for (let t = FRAMES - 1; t >= 0; t--) {
    const base = t * words
    inner.fill(0, base, base + n * stride)
    inner.fill(0, base + words - n * stride, base + words)
    for (let y = n; y < ROWS - n; y++) {
      const i = base + y * stride
      inner[i] &= -1 << n
      inner[i + 2] &= 0xffffffff >>> n
    }
    if (t < FRAMES - 1) step(inner, base, inner, base, inner, base + words)
  }
  return inside(inner, 0, sx, sy) ? inner : river
}
function trace(river: Uint32Array, search = river) {
  const path: Point[] = []
  let x = sx,
    y = sy,
    dir = 0,
    narrowest = { cells: COLS, frame: 0 }
  for (let t = 0; t < FRAMES; t++) {
    if (t) {
      // Prefer holding when clear, anticipate closures, penalize turns.
      let best = -Infinity,
        next = -1
      for (let d = 0; d < 5; d++) {
        const [dx, dy] = stencil[d],
          u = x + dx,
          v = y + dy
        if (!inside(search, t, u, v)) continue
        let hold = 0
        while (hold < 24 && t + hold < FRAMES && inside(search, t + hold, u, v)) hold++
        let score =
          hold * 3 + (d === 0 ? 6 : d === dir ? 3 : 0) - 0.012 * ((u - sx) ** 2 + (v - sy) ** 2)
        for (const [a, b] of stencil) score += inside(search, t, u + a, v + b) ? 1 : 0
        if (score > best) {
          best = score
          next = d
        }
      }
      if (next < 0) throw Error('broken kernel')
      dir = next
      x += stencil[dir][0]
      y += stencil[dir][1]
    }
    let left = x,
      right = x
    while (inside(river, t, left - 1, y)) left--
    while (inside(river, t, right + 1, y)) right++
    if (right - left + 1 < narrowest.cells) narrowest = { cells: right - left + 1, frame: t }
    path.push([x * 4 + 2, y * 4 + 2])
  }
  return { path, narrowest }
}

/**
 * Fraction of short reference paths exposed to inflated hazards. The 8 probes
 * correspond to habits in profile.ts. Sweep from a uniform 8x8 set of anchors
 * every 12 ticks, reflecting at playable bounds. These are scoring features
 * only. Neither sampling nor player data participates in the proof.
 */
function probeRisk(safe: Uint32Array) {
  const hits = new Array<number>(8).fill(0)
  let trials = 0
  const reflect = (v: number, size: number) => (v < 1 ? 2 - v : v > size - 2 ? 2 * (size - 2) - v : v)
  for (let t = 0; t < FRAMES; t += 12) {
    for (let row = 0; row < 8; row++)
      for (let col = 0; col < 8; col++) {
        const x = 6 + 12 * col,
          y = 7 + 14 * row
        const sign = (row + col + t / 12) % 2 === 0 ? 1 : -1
        const horizontal = (row + t / 12) % 2 === 0
        trials++
        for (let h = 0; h < 8; h++) {
          for (let k = 0; k < 12; k++) {
            const distance =
              h === 0 ? 0 : h === 1 ? Math.round(0.425 * k) : h === 5 ? Math.min(k, 12 - k) : k
            const alongX = h === 3 || (h !== 4 && horizontal)
            let u = x + (alongX ? sign * distance : 0),
              v = y + (alongX ? 0 : sign * distance)
            if (h === 6) {
              // Trace all four edges, one cell beyond the excluded border.
              const edge = (row + col) % 4
              u = edge === 0 ? 2 : edge === 1 ? COLS - 3 : x + sign * k
              v = edge === 2 ? 2 : edge === 3 ? ROWS - 3 : y + sign * k
            }
            if (h === 7) {
              u = x
              v = Math.floor(y / 2) - k
            }
            if (!inside(safe, t + k, reflect(u, COLS), reflect(v, ROWS))) {
              hits[h]++
              break
            }
          }
        }
      }
  }
  return hits.map((n) => n / trials)
}

/** Precondition: the player's current float position has passed collision checks. */
export function canJoin(river: Uint32Array, t: number, [x, y]: Point) {
  if (t === FRAMES - 1) return true
  const u = Math.floor(x / CELL),
    v = Math.floor(y / CELL)
  for (let j = v - 1; j <= v + 1; j++)
    for (let i = u - 1; i <= u + 1; i++)
      if (
        inside(river, t + 1, i, j) &&
        (x - i * CELL - 2) ** 2 + (y - j * CELL - 2) ** 2 <= maxSpeed ** 2
      )
        return true
  return false
}

// A keyboard run starts at tick zero, with 1,199 movement samples. Share
// the world cursor across routes, but clamp and collide each player exactly.
const compass = [
  ['Up', 0, -4],
  ['Up-Right', 4, -4],
  ['Right', 4, 0],
  ['Down-Right', 4, 4],
  ['Down', 0, 4],
  ['Down-Left', -4, 4],
  ['Left', -4, 0],
  ['Up-Left', -4, -4],
] as const
export const TAP_TICKS = [12, 24, 36, 44, 60] as const
export function trivialEscapes(events: readonly Bullet[]) {
  const routes = compass.flatMap(([name, dx, dy]) => {
    const hold = { dx, dy, ticks: FRAMES, point: START as Point, label: 'holding ' + name }
    return dx && dy
      ? [hold]
      : [
          hold,
          ...TAP_TICKS.map((ticks) => ({
            ...hold,
            ticks,
            label: ticks + '-tick ' + name + ' tap then idle',
          })),
        ]
  })
  // Match the pointer's signed sixteenth-pixel quantization before speed clamping.
  let center: Point | null = START
  const at = world(events)
  for (let t = 0; t < FRAMES && (routes.length || center); t++) {
    const live = at(t)
    if (center) {
      if (t) {
        const dx: number = W / 2 - center[0],
          dy: number = H / 2 - center[1]
        const scale = Math.min(1, maxSpeed / Math.max(Math.abs(dx), Math.abs(dy)))
        center = move(
          center,
          Math.round(dx * scale * 16) / 16,
          Math.round(dy * scale * 16) / 16,
          maxSpeed,
        )
      }
      if (clearance(center, live) <= 0) center = null
    }
    for (let i = routes.length - 1; i >= 0; i--) {
      const r = routes[i]
      if (t && t <= r.ticks) r.point = move(r.point, r.dx, r.dy, maxSpeed)
      if (clearance(r.point, live) <= 0) routes.splice(i, 1)
    }
  }
  const escapes = routes.map((r) => r.label)
  if (center) escapes.push('holding pointer at center')
  return escapes
}

export interface ProofOptions {
  /** For isolated solver tests on sparse synthetic fields only. */
  allowTrivial?: boolean
  /** Test-only escape hatch for e.g. tutorial patterns. */
  allowIdle?: boolean
  /** Prefer a witness this many cells from the edge when a route exists. */
  inset?: number
}

export function solve(
  events: readonly Bullet[],
  { allowIdle = false, allowTrivial = false, inset = 6 }: ProofOptions = {},
) {
  const { safe, ...metrics } = raster(events)
  const river = new Uint32Array(safe.length)
  const counts = new Uint16Array(FRAMES)
  const end = (FRAMES - 1) * words
  river.set(safe.subarray(end), end)
  counts[FRAMES - 1] = river.subarray(end).reduce((s, w) => s + pop(w), 0)
  for (let t = FRAMES - 2; t >= 0; t--)
    counts[t] = step(river, t * words, safe, t * words, river, (t + 1) * words)
  if (!inside(river, 0, sx, sy))
    return {
      status: 'REJECTED',
      reason: 'no-path',
      ...metrics,
      counts,
      counterexample: counterexample(safe),
    } as const
  if (allowIdle !== true && (metrics.idleHit === null || metrics.idleHit > IDLE_DEADLINE))
    return { status: 'REJECTED', reason: 'idle', ...metrics, counts, deadline: IDLE_DEADLINE } as const
  if (allowTrivial !== true) {
    const routes = trivialEscapes(events)
    if (routes.length)
      return { status: 'REJECTED', reason: 'trivial-escape', routes, ...metrics, counts } as const
  }
  const { path, narrowest } = trace(river, inset ? insetRiver(river, inset) : river)
  const verification = replay(events, path)
  if (!verification.ok) return { status: 'FALSE_WITNESS', verification } as const
  return { status: 'PROVEN', ...metrics, events, counts, river, path, narrowest, verification } as const
}
export type Proof = Extract<ReturnType<typeof solve>, { status: 'PROVEN' }>
