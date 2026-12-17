import assert from 'node:assert/strict'
import test from 'node:test'
import {
  encodeInputs,
  decodeInputs,
  reconstruct,
  lemmas,
  compile,
  solve,
  move,
  START,
  MAX_LOG,
} from '@qed/engine'
import golden from './proofs.json' with { type: 'json' }
const nonce = '01'.repeat(16),
  hash = golden['Lemma 01'],
  idle = { dx: 0, dy: 0, focus: false }
const decode = (bytes) => decodeInputs(bytes, nonce, hash)
const encode = (inputs) => encodeInputs(inputs, nonce, hash)
test('QEI1 control runs are little endian, quantized and bound to nonce and proof', () => {
  const log = encode([idle, idle, { dx: -64, dy: 32, focus: true }])
  assert.deepEqual(
    Array.from(new Uint8Array(log, 52)),
    [2, 0, 2, 0, 0, 0, 0, 0, 0, 1, 0, 192, 255, 32, 0, 1],
  )
  assert.deepEqual(decode(log), [idle, idle, { dx: -64, dy: 32, focus: true }])
  assert.throws(() => decodeInputs(log, 'ff'.repeat(16), hash))
  assert.throws(() => decodeInputs(log, nonce, 'f'.repeat(64)))
  assert.throws(() => encode([]))
  assert.throws(() => encode([idle, { ...idle, dx: -65 }]))
  assert.throws(() => encode([{ ...idle, dy: 0.5 }]))
  assert.throws(() => encode(Array(1200).fill(idle)))
  const events = compile(lemmas[0].score)
  const inputs = Array(100).fill(idle)
  const result = reconstruct(events, inputs)
  assert.equal(result.survivedFrames, 100)
  assert.equal(result.samples.length, 101)
  assert(!result.cleared)
  assert.throws(() => reconstruct(events, inputs.slice(1)))
  assert.throws(() => reconstruct(events, [...inputs, idle]))
})
test('QEI1 refuses invalid headers, flags, axes, durations, suffixes and size', () => {
  for (const [i, v] of [
    [0, 0],
    [52, 0],
    [54, 0],
    [54, 1200],
    [56, 65],
    [58, -65],
    [60, 2],
  ]) {
    const log = encode([idle])
    if (i === 60) new DataView(log).setUint8(i, v)
    else new DataView(log).setInt16(i, v, true)
    assert.throws(() => decode(log))
  }
  const log = encode([idle])
  assert.throws(() => decode(log.slice(0, -1)))
  for (const n of [1, MAX_LOG]) {
    const longer = new Uint8Array(log.byteLength + n)
    longer.set(new Uint8Array(log))
    assert.throws(() => decode(longer.buffer))
  }
  const focus = { dx: 64, dy: -63, focus: true }
  const all = [focus, ...Array(1198).fill(idle)]
  assert.deepEqual(
    reconstruct([{ ...compile(lemmas[0].score)[0], life: 1 }], decode(encode(all))).samples[1].position,
    move(START, 4, -63 / 16, 1.7),
  )
})
test('every seed witness round trips through the referee, including stationary ticks', () => {
  for (const { score, id } of lemmas) {
    const p = solve(compile(score))
    const input = p.path
      .slice(1)
      .map(([x, y], i) => ({ dx: (x - p.path[i][0]) * 16, dy: (y - p.path[i][1]) * 16, focus: false }))
    const log = encodeInputs(input, nonce, golden[id])
    const result = reconstruct(p.events, decodeInputs(log, nonce, golden[id]))
    assert.deepEqual(
      result.samples.map((s) => s.position),
      p.path,
    )
    assert.equal(result.survivedFrames, 1200)
    assert(result.cleared)
  }
})
