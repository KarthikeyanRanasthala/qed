import { FRAMES, START, clearance, world, move, replay, type Bullet } from './physics.js'
import { fingerprint, type Sample } from './profile.js'

export type RunInput = { dx: number; dy: number; focus: boolean }
export const MAX_LOG = 16384
// QEI1 | 16-byte nonce | QED1 SHA-256 | u16 run count | 7 bytes per run.
const header = 54,
  record = 7
function check(dx: number, dy: number, focus: number) {
  if (
    !Number.isInteger(dx) ||
    !Number.isInteger(dy) ||
    Math.abs(dx) > 64 ||
    Math.abs(dy) > 64 ||
    !(focus === 0 || focus === 1)
  )
    throw Error('invalid controls')
}
function prefix(nonce: string, hash: string) {
  if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(hash)) throw Error('invalid identity')
  const bytes = new Uint8Array(header)
  bytes.set([81, 69, 73, 49])
  for (let i = 0; i < 48; i++) bytes[i + 4] = parseInt((nonce + hash).slice(2 * i, 2 * i + 2), 16)
  return bytes
}
export function encodeInputs(inputs: readonly RunInput[], nonce: string, hash: string): ArrayBuffer {
  if (!inputs.length || inputs.length >= FRAMES) throw Error('input length')
  const bytes = new Uint8Array(header + record * inputs.length),
    v = new DataView(bytes.buffer)
  bytes.set(prefix(nonce, hash))
  let n = 0,
    o = 0,
    prev: RunInput | undefined
  for (const input of inputs) {
    const { dx, dy, focus } = input
    check(dx, dy, +focus)
    if (prev && prev.dx === dx && prev.dy === dy && prev.focus === focus)
      v.setUint16(o, v.getUint16(o, true) + 1, true)
    else {
      o = header + n++ * record
      v.setUint16(o, 1, true)
      v.setInt16(o + 2, dx, true)
      v.setInt16(o + 4, dy, true)
      v.setUint8(o + 6, +focus)
    }
    prev = input
  }
  v.setUint16(header - 2, n, true)
  return bytes.buffer.slice(0, header + n * record)
}
export function decodeInputs(buffer: ArrayBuffer, nonce: string, hash: string): RunInput[] {
  if (buffer.byteLength > MAX_LOG || buffer.byteLength < header + record) throw Error('input length')
  const v = new DataView(buffer),
    n = v.getUint16(header - 2, true)
  const expected = prefix(nonce, hash)
  for (let i = 0; i < header - 2; i++) if (v.getUint8(i) !== expected[i]) throw Error('input binding')
  if (!n || n >= FRAMES || buffer.byteLength !== header + record * n) throw Error('input length')
  const result: RunInput[] = []
  for (let i = 0; i < n; i++) {
    const o = header + i * record,
      ticks = v.getUint16(o, true),
      dx = v.getInt16(o + 2, true),
      dy = v.getInt16(o + 4, true),
      flag = v.getUint8(o + 6)
    check(dx, dy, flag)
    if (!ticks || result.length + ticks >= FRAMES) throw Error('input duration')
    for (let j = 0; j < ticks; j++) result.push({ dx, dy, focus: !!flag })
  }
  return result
}
export function reconstruct(events: readonly Bullet[], inputs: readonly RunInput[]) {
  const at = world(events),
    samples: Sample[] = [{ position: START }]
  if (clearance(START, at(0)) <= 0) throw Error('spawn')
  let hit = false,
    position = START
  for (const { dx, dy, focus } of inputs) {
    if (hit) throw Error('extra input')
    position = move(position, dx / 16, dy / 16, focus ? 1.7 : 4)
    hit = clearance(position, at(samples.length)) <= 0
    samples.push({ position, focus })
  }
  if (
    !hit &&
    (samples.length !== FRAMES ||
      !replay(
        events,
        samples.map((s) => s.position),
      ).ok)
  )
    throw Error('incomplete replay')
  // The collision sample contributes to occupancy but is not a survived tick.
  return {
    survivedFrames: samples.length - Number(hit),
    cleared: !hit,
    fingerprint: fingerprint(samples),
    samples,
  }
}
