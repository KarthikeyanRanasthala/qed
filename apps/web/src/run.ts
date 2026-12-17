import {
  START,
  FRAMES,
  move,
  clearance,
  world,
  canJoin,
  fingerprint,
  replay,
  type Sample,
  type Point,
  type Bullet,
} from '@qed/engine'
import type { Spark } from './scene/shots'
import type { Certificate } from './source'

export type Input = { dx: number; dy: number; focus: boolean }
export function quantize(dx: number, dy: number, focus: boolean): Input {
  const scale = Math.min(1, 4 / Math.max(Math.abs(dx), Math.abs(dy)))
  return { dx: Math.round(dx * scale * 16), dy: Math.round(dy * scale * 16), focus }
}
export function schedule(events: readonly Bullet[]) {
  const volleys: Bullet[][] = Array.from({ length: FRAMES }, () => [])
  const active = new Uint16Array(FRAMES),
    pulse = new Float32Array(FRAMES)
  for (const b of events) {
    if (volleys[b.birth].some((v) => v.part === b.part)) continue
    volleys[b.birth].push(b)
    for (let t = b.birth; t < Math.min(FRAMES, b.birth + 18); t++) {
      active[t] |= 1 << b.part
      pulse[t] = Math.max(pulse[t], Math.exp((b.birth - t) / 6))
    }
  }
  return { volleys, active, pulse }
}
export class Run {
  private at: ReturnType<typeof world>
  private near: Uint8Array
  private nextSpark = 0
  inputs: Input[] = []
  samples: Sample[] = [{ position: START }]
  sparks: Spark[] = Array.from({ length: 112 }, () => ({ x: 0, y: 0, angle: 0, speed: 0, born: -100 }))
  point: Point = START
  tick = 0
  grazes = 0
  outside = false
  result?: 'hit' | 'clear'
  profile?: number[]
  private events: readonly Bullet[]
  constructor(events: readonly Bullet[]) {
    this.events = events
    this.at = world(events)
    this.near = new Uint8Array(events.length)
    if (clearance(START, this.at(0)) <= 0) throw Error('Unsafe spawn')
  }
  advance(input: Input, proof?: Certificate) {
    if (this.result) return
    this.inputs.push(input)
    this.point = move(this.point, input.dx / 16, input.dy / 16, input.focus ? 1.7 : 4)
    this.samples.push({ position: this.point, focus: input.focus })
    const live = this.at(++this.tick)
    const gap = clearance(this.point, live)
    if (gap <= 0) this.result = 'hit'
    else {
      this.outside = !!proof && !canJoin(proof.river, this.tick, this.point)
      if (this.tick === FRAMES - 1) {
        const replayed = replay(
          this.events,
          this.samples.map((s) => s.position),
        )
        if (!replayed.ok) throw Error('Run did not pass replay')
        this.result = 'clear'
      }
      for (const b of live) {
        const dx = b.x - this.point[0],
          dy = b.y - this.point[1]
        const close = dx * dx + dy * dy <= (b.bullet.r + 8) ** 2
        if (close && !this.near[b.id]) {
          this.grazes++
          for (let j = 0; j < 7; j++) {
            const s = this.sparks[this.nextSpark++ % this.sparks.length]
            s.x = this.point[0]
            s.y = this.point[1]
            s.born = this.tick
            s.angle = Math.atan2(dy, -dx) + Math.sin(b.id * 3 + j * 4) * 1.36
            s.speed = 1 + Math.cos(j * 11 + b.id) * 0.67
          }
        }
        this.near[b.id] = +close
      }
    }
    if (this.result) this.profile = fingerprint(this.samples)
  }
}
