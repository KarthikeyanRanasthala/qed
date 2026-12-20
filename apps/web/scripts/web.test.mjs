import assert from 'node:assert/strict'
import test from 'node:test'
import { compile, lemmas, VISUAL_COLS as W, VISUAL_ROWS as H, FRAMES, solve } from '@qed/engine'
import { fields } from '../src/distance.ts'
import { commissionRetry } from '../src/commissionRetry.ts'
import { Run, quantize, schedule } from '../src/run.ts'

test('R8 signed Euclidean distance agrees with a scalar search including padded and uniform frames', () => {
  const area = W * H,
    mask = new Uint8Array(area * 4)
  mask.fill(255, area, area * 2)
  for (let i = area * 2; i < area * 3; i++) mask[i] = (i * 83) % 97 < 27 ? 255 : 0
  mask[3 * area + 14 * W + 7] = 255
  const { distance, width } = fields(mask)
  for (let i = 0; i < mask.length; i++) {
    const x = i % W,
      y = Math.floor((i % area) / W),
      start = i - (i % area)
    let square = 16
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const u = x + dx,
          v = y + dy
        const other = u < 0 || v < 0 || u >= W || v >= H ? 0 : mask[start + v * W + u]
        if (mask[i] !== other) square = Math.min(square, dx * dx + dy * dy)
      }
    assert.equal(distance[i], Math.round(255 * (0.5 + (Math.sqrt(square) * (mask[i] ? 1 : -1)) / 8)))
  }
  assert.equal(width[3 * area + 14 * W + 7], 64)
  assert.equal(width[area + W * 7 + 7], 255)
})
test('one cue per emitting part per tick and a fading visual envelope', () => {
  const { volleys, pulse, active } = schedule(compile(lemmas[0].score))
  assert.deepEqual(
    volleys[0].map((b) => b.part),
    [0, 1],
  )
  assert.equal(volleys[1].length, 0)
  assert.equal(volleys[40].length, 1)
  assert.equal(active[40], 1)
  assert.equal(active[64], 2)
  assert.equal(active[320], 3)
  assert.ok(pulse[40] > pulse[41])
})
test('bounded inputs, focus, hit prefix and occupancy at the first collision', () => {
  assert.deepEqual(quantize(100, 50, false), { dx: 64, dy: 32, focus: false })
  const events = compile(lemmas[0].score),
    cert = solve(events)
  const focused = new Run(events)
  focused.advance(quantize(0, -4, true), cert)
  assert.deepEqual(focused.point, [194, 384.3])
  const run = new Run(events)
  let warned = false
  for (let t = 1; t < FRAMES; t++) {
    run.advance(quantize(0, 0, false), cert)
    if (run.outside && !run.result) warned = true
  }
  assert.ok(warned)
  assert.equal(run.result, 'hit')
  assert.equal(run.tick, cert.idleHit)
  assert.equal(run.inputs.length, cert.idleHit)
  assert.equal(run.samples.length, cert.idleHit + 1)
  assert.equal(run.profile[14], 1)
  assert.equal(run.grazes, 1)
  assert.ok(run.sparks.some((s) => s.born > 0))
})
test('following the exact witness clears and stays certified throughout', () => {
  const events = compile(lemmas[11].score),
    cert = solve(events)
  const run = new Run(events)
  for (const [x, y] of cert.path.slice(1)) {
    run.advance(quantize(x - run.point[0], y - run.point[1], false), cert)
    assert.equal(run.outside, false)
  }
  assert.equal(run.result, 'clear')
  assert.equal(run.samples.length, FRAMES)
  assert.deepEqual(
    run.samples.map((s) => s.position),
    cert.path,
  )
})

test('commission retry hints round up, handle sub-minute and long waits, and use local time', () => {
  const at = new Date(2026, 11, 20, 22, 25).getTime()
  const local = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  for (const [ms, expected] of [
    [1000, '<1 min'],
    [59999, '<1 min'],
    [60000, '1 min'],
    [240001, '5 min'],
    [300000, '5 min'],
    [3600000, '1 hr'],
    [3899999, '1 hr 5 min'],
    [83880000, '23 hr 18 min'],
  ])
    assert.equal(
      commissionRetry(ms, at),
      'Commission limit reached · Try again in ' + expected + ' (at ' + local + ')',
    )
})
