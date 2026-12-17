import { W, H, FRAMES, playerRadius, range, type Point } from './physics.js'

export const habits = [
  'still',
  'focus',
  'sprint',
  'horizontal',
  'vertical',
  'reversal',
  'edge',
  'forward',
] as const
export type Sample = { position: Point; focus?: boolean }
export type Vector = readonly number[]

/** Fractions of recorded ticks, row-major from top left. Habit dimensions can overlap. */
export function fingerprint(samples: readonly Sample[]): number[] {
  range(samples.length, 1, FRAMES, 'samples', true)
  const counts = new Array<number>(24).fill(0)
  let prevX = 0,
    prevY = 0
  for (let t = 0; t < samples.length; t++) {
    const {
      position: [x, y],
      focus,
    } = samples[t]
    range(x, playerRadius, W - playerRadius, 'x')
    range(y, playerRadius, H - playerRadius, 'y')
    const prev = samples[Math.max(0, t - 1)].position
    const dx = x - prev[0],
      dy = y - prev[1],
      speed2 = dx * dx + dy * dy
    counts[Math.floor((y * 4) / H) * 4 + Math.floor((x * 4) / W)]++
    if (speed2 < 0.25) counts[16]++
    if (focus) counts[17]++
    if (speed2 >= 9) counts[18]++
    if (Math.abs(dx) >= 0.5 && Math.abs(dx) >= Math.abs(dy)) counts[19]++
    if (Math.abs(dy) >= 0.5 && Math.abs(dy) > Math.abs(dx)) counts[20]++
    if (dx * prevX + dy * prevY < -0.25) counts[21]++
    if (Math.min(x, y, W - x, H - y) < 32) counts[22]++
    if (y < H / 2) counts[23]++
    prevX = dx
    prevY = dy
  }
  return counts.map((v) => v / samples.length)
}

/** Calibrate behavioral weight independently of absolute bullet density.
 * Use this same projection on BOTH sides of the Convex cosine index. */
export function matchVector(vector: Vector): number[] {
  range(vector.length, 24, 24, 'vector dimension')
  const result = Array.from(vector, (v) => range(v, 0, 1, 'feature'))
  for (const start of [0, 16]) {
    const end = start === 0 ? 16 : 24
    let norm = 0
    for (let i = start; i < end; i++) norm += result[i] ** 2
    const scale = (start === 0 ? 1 : 0.5) / (Math.sqrt(norm) || 1)
    for (let i = start; i < end; i++) result[i] *= scale
  }
  return result
}

export function cosine(a: Vector, b: Vector): number {
  range(a.length, 24, 24, 'vector dimension')
  range(b.length, 24, 24, 'vector dimension')
  let ab = 0,
    aa = 0,
    bb = 0
  for (let i = 0; i < 24; i++) {
    const x = range(a[i], 0, 1, 'feature'),
      y = range(b[i], 0, 1, 'feature')
    ab += x * y
    aa += x * x
    bb += y * y
  }
  return aa * bb ? Math.min(1, ab / Math.sqrt(aa * bb)) : 0
}

/** Ratio to the library's mean cosine. A zero baseline has no defined lift. */
export function targetingLift(profile: Vector, danger: Vector, library: readonly Vector[]) {
  if (!library.length) throw new Error('empty baseline')
  const target = matchVector(profile)
  const score = (v: Vector) => cosine(target, matchVector(v))
  const similarity = score(danger)
  const baseline = library.reduce((total, v) => total + score(v), 0) / library.length
  return { similarity, baseline, lift: baseline === 0 ? null : similarity / baseline }
}
