import {
  FRAMES,
  W,
  H,
  MAX_TOTAL,
  cos,
  sin,
  range,
  validateTimeline,
  primitives,
  type Bullet,
  type Color,
  type Kind,
  type Primitive,
} from './physics.js'

/** First primitive is the motif. The others are legal counterpoint. */
export const families = {
  rose: { allowed: ['petal', 'ring', 'fan'], style: 'Faceted petals inside concentric halos' },
  curtain: { allowed: ['curtain', 'rain', 'cross'], style: 'Traveling windows in sheets of amber' },
  fan: { allowed: ['fan', 'rain', 'ring'], style: 'Sweeping quills and staccato rain' },
  lattice: { allowed: ['cross', 'curtain', 'ring'], style: 'Mirrored knots on intersecting diagonals' },
  orbital: { allowed: ['orbit', 'ring', 'fan'], style: 'Moving foci with lunar crescent tails' },
  vortex: { allowed: ['spiral', 'ring', 'rain'], style: 'One rotating core with a contrasting pulse' },
} as const
export type Family = keyof typeof families
type Oscillator = { base: number; amplitude: number; degrees: number; phase?: number }
type Signal = number | Oscillator
type PartBase = {
  from?: number
  until?: number
  every: number
  speed: number
  r?: number
  life?: number
  color?: Color
  spin?: number
}
type Source = { x?: Signal; y?: Signal }
type Radial = Source & { phase?: number; turn?: number }
type Count = { n: number }
export type Part = PartBase &
  (
    | ({ primitive: 'ring' | 'spiral' } & Radial & Count)
    | ({ primitive: 'petal'; lobes: number; depth: number } & Radial & Count)
    | ({ primitive: 'cross' } & Radial)
    | ({
        primitive: 'curtain'
        edge: 'top' | 'bottom' | 'left' | 'right'
        gap: Signal
        width: number
      } & Count)
    | ({ primitive: 'fan'; angle: Signal; spread: number } & Source & Count)
    | ({ primitive: 'rain'; angle: Signal; width: number } & Source & Count)
    | ({ primitive: 'orbit'; radius: number; offset: number } & Radial & Count)
  )
export type Score = { family: Family; parts: readonly Part[] }

const defaults: Record<Primitive, readonly [Kind, Color, number]> = {
  ring: ['orb', 'amber', 0],
  spiral: ['crystal', 'rose', 5],
  curtain: ['needle', 'amber', 0],
  fan: ['needle', 'amber', 0],
  cross: ['crescent', 'rose', -5],
  rain: ['orb', 'rose', 0],
  petal: ['crystal', 'rose', -4],
  orbit: ['crescent', 'amber', 4],
}

function keys(obj: object, allowed: string[]) {
  for (const key of Object.keys(obj)) if (!allowed.includes(key)) throw new Error('unknown field ' + key)
}
function signal(value: Signal, i: number) {
  if (typeof value === 'number') return range(value, -3600, 3600, 'signal')
  keys(value, ['base', 'amplitude', 'degrees', 'phase'])
  const valid = (v: number) => range(v, -3600, 3600, 'oscillator')
  return (
    valid(value.base) + valid(value.amplitude) * sin(valid(value.phase ?? 0) + valid(value.degrees) * i)
  )
}
function checkPart(p: Part) {
  const fields = ['primitive', 'from', 'until', 'every', 'speed', 'r', 'life', 'color', 'spin']
  if (p.primitive !== 'cross') {
    range(p.n, 1, 160, 'n', true)
    fields.push('n')
  }
  if (p.primitive !== 'curtain') fields.push('x', 'y')
  if (p.primitive === 'curtain') {
    fields.push('edge', 'gap', 'width')
    if (!['top', 'bottom', 'left', 'right'].includes(p.edge)) throw new Error('invalid curtain edge')
    range(p.width, 0, H, 'width')
  } else if (p.primitive === 'fan') {
    fields.push('angle', 'spread')
    range(p.spread, 0, 360, 'spread')
  } else if (p.primitive === 'rain') {
    fields.push('angle', 'width')
    range(p.width, 0, W * 2, 'width')
  } else {
    fields.push('phase', 'turn')
    range(p.phase ?? 0, -3600, 3600, 'phase')
    range(p.turn ?? 0, -360, 360, 'turn')
    // A fast train of turning rings is a spiral in disguise.
    if (p.primitive === 'ring' && p.turn && p.every < 18)
      throw new Error('rotating ring cadence overlaps spiral')
    if (p.primitive === 'spiral' && (!p.turn || (p.turn * p.n) % 360 === 0))
      throw new Error('spiral must turn')
    if (p.primitive === 'orbit') {
      fields.push('radius', 'offset')
      range(p.radius, 1, W, 'radius')
      range(p.offset, -360, 360, 'offset')
      if (!p.turn || (p.turn * p.n) % 360 === 0) throw new Error('orbit must turn')
    }
    if (p.primitive === 'petal') {
      fields.push('lobes', 'depth')
      range(p.lobes, 2, 12, 'lobes', true)
      range(p.depth, 0.05, 0.85, 'depth')
      if (p.n < 3 * p.lobes) throw new Error('undersampled petal')
    }
  }
  keys(p, fields)
  range(p.every, 1, FRAMES, 'every', true)
  range(p.from ?? 0, 0, FRAMES - 1, 'from', true)
  range(p.until ?? FRAMES, (p.from ?? 0) + 1, FRAMES, 'until', true)
  range(p.speed, 0.1, 9, 'speed')
  range(p.r ?? 3, 1, 12, 'radius')
  range(p.life ?? FRAMES, 1, FRAMES, 'life', true)
  range(p.spin ?? 0, -36, 36, 'spin')
  if (p.color !== undefined && p.color !== 'amber' && p.color !== 'rose')
    throw new Error('unknown color')
}

export function motif(score: Score) {
  return score.parts
    .map((p) => p.primitive)
    .sort()
    .join('+')
}

/** Supply the player's last six published scores, oldest first. */
export function validateDiversity(score: Score, recent: readonly Score[] = []) {
  keys(score, ['family', 'parts'])
  if (!Object.hasOwn(families, score.family)) throw new Error('unknown family')
  if (!Array.isArray(score.parts)) throw new Error('expected parts')
  range(score.parts.length, 2, 16, 'parts', true)
  const allowed: readonly Primitive[] = families[score.family].allowed
  const names = score.parts.map((p) => p.primitive)
  if (names.some((n) => !primitives.includes(n) || !allowed.includes(n)))
    throw new Error('primitive outside family')
  if (!names.includes(allowed[0]) || new Set(names).size < 2)
    throw new Error('need motif and counterpoint')
  if (names.filter((n) => n === 'spiral').length > 1) throw new Error('only one spiral allowed')
  if (recent.slice(-2).some((s) => s.family === score.family)) throw new Error('recent family')
  if (recent.slice(-6).some((s) => motif(s) === motif(score))) throw new Error('repeated motif')
  for (const p of score.parts) checkPart(p)
}

/** Pure, bounded data compiler. Angles, positioning and rain use no host RNG or transcendental trig. */
export function compile(score: Score, recent: readonly Score[] = []): Bullet[] {
  validateDiversity(score, recent)
  const out: Bullet[] = []
  let seed = 139
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  score.parts.forEach((p, part) => {
    const [kind, color, spin] = defaults[p.primitive]
    const initial = out.length
    for (let birth = p.from ?? 0, i = 0; birth < (p.until ?? FRAMES); birth += p.every, i++) {
      function emit(x: number, y: number, degrees: number, speed = p.speed) {
        if (out.length >= MAX_TOTAL) throw new Error('total bullet limit')
        const angle = ((Math.round(degrees) % 360) + 360) % 360
        out.push({
          birth,
          life: p.life ?? FRAMES,
          x,
          y,
          vx: speed * cos(angle),
          vy: speed * sin(angle),
          r: p.r ?? 3,
          primitive: p.primitive,
          kind,
          color: p.color ?? color,
          angle,
          spin: p.spin ?? spin,
          part,
        })
      }
      if (p.primitive === 'curtain') {
        const side = p.edge === 'left' || p.edge === 'right',
          gap = signal(p.gap, i)
        for (let j = 0; j < p.n; j++) {
          const pos = ((j + 0.5) * (side ? H : W)) / p.n
          if (Math.abs(pos - gap) < p.width / 2) continue
          emit(
            side ? (p.edge === 'left' ? 0 : W) : pos,
            side ? pos : p.edge === 'top' ? 0 : H,
            { top: 90, bottom: 270, left: 0, right: 180 }[p.edge],
          )
        }
        continue
      }
      const x = signal(p.x ?? W / 2, i),
        y = signal(p.y ?? (p.primitive === 'rain' ? 0 : 84), i)
      const n = p.primitive === 'cross' ? 4 : p.n
      for (let j = 0; j < n; j++) {
        if (p.primitive === 'fan')
          emit(x, y, signal(p.angle, i) + p.spread * (n === 1 ? 0 : j / (n - 1) - 0.5))
        else if (p.primitive === 'rain')
          emit(x + p.width * ((j + random()) / n - 0.5), y - random() * 30, signal(p.angle, i))
        else {
          const a = (360 * j) / n,
            theta = a + (p.phase ?? 0) + i * (p.turn ?? 0)
          if (p.primitive === 'orbit')
            emit(x + p.radius * cos(theta), y + p.radius * sin(theta), theta + p.offset)
          else if (p.primitive === 'petal')
            emit(x, y, theta, p.speed * (1 - (p.depth * (1 - cos(p.lobes * a))) / 2))
          else emit(x, y, theta)
        }
      }
    }
    if (out.length === initial) throw new Error('empty part')
  })
  const primary = families[score.family].allowed[0]
  const weight = out.filter((b) => b.primitive === primary).length / out.length
  if (weight < 0.25 || weight > 0.95) throw new Error('motif must account for 25–95% of shots')
  out.sort((a, b) => a.birth - b.birth)
  validateTimeline(out)
  return out
}
