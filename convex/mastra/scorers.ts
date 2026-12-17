import {
  targetingLift,
  world,
  compile,
  playerRadius,
  maxSpeed,
  CELL,
  COLS,
  ROWS,
  MAX_ALIVE,
  type Score,
  type Proof,
  type Bullet,
} from '@qed/engine'

const quadrants = [
  [0, 1, 4, 5],
  [2, 3, 6, 7],
  [8, 9, 12, 13],
  [10, 11, 14, 15],
]
export const zones = ['upper left', 'upper right', 'bottom left', 'bottom right']
function mean(v: readonly number[], q: number) {
  return quadrants[q].reduce((n, i) => n + v[i], 0) / 4
}
export function favorite(profile: readonly number[]) {
  const p = quadrants.map((_, i) => mean(profile, i))
  return p.indexOf(Math.max(...p))
}
export function targeting(profile: number[], danger: number[], seeds: number[][]) {
  const q = favorite(profile),
    base = seeds.reduce((n, r) => n + mean(r, q), 0) / seeds.length
  return {
    ...targetingLift(profile, danger, seeds),
    quadrant: q,
    quadrantLift: base ? mean(danger, q) / base : null,
  }
}
export function masks(events: readonly Bullet[]) {
  const at = world(events)
  return [240, 480, 720, 960].map((t) => {
    const mask = new Uint8Array(COLS * ROWS)
    for (const p of at(t)) {
      const r = p.bullet.r + playerRadius + maxSpeed
      for (let y = Math.max(0, Math.floor((p.y - r) / CELL)); y < ROWS && y * CELL + 2 <= p.y + r; y++)
        for (let x = Math.max(0, Math.floor((p.x - r) / CELL)); x < COLS && x * CELL + 2 <= p.x + r; x++)
          if ((x * CELL + 2 - p.x) ** 2 + (y * CELL + 2 - p.y) ** 2 <= r * r) mask[y * COLS + x] = 1
    }
    return mask
  })
}
function jaccard(a: Uint8Array, b: Uint8Array) {
  let union = 0,
    both = 0
  for (let i = 0; i < a.length; i++) {
    union += a[i] | b[i]
    both += a[i] & b[i]
  }
  return union ? 1 - both / union : 0
}
export function primitiveDistance(a: Score, b: Score) {
  const rest = b.parts.map((p) => p.primitive)
  let shared = 0
  for (const p of a.parts) {
    const i = rest.indexOf(p.primitive)
    if (i >= 0) {
      rest.splice(i, 1)
      shared++
    }
  }
  return 1 - shared / (a.parts.length + rest.length)
}
export function novelty(score: Score, p: Proof, recent: { score: Score; peak: number }[]) {
  const here = masks(p.events)
  return Math.min(
    1,
    ...recent.slice(-6).map((old) => {
      const there = masks(compile(old.score))
      return (
        0.4 * primitiveDistance(score, old.score) +
        (0.4 * here.reduce((sum, m, i) => sum + jaccard(m, there[i]), 0)) / 4 +
        (0.2 * Math.abs(p.peak - old.peak)) / MAX_ALIVE
      )
    }),
  )
}
