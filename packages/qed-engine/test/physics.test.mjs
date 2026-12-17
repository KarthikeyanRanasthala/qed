import test from 'node:test'
import assert from 'node:assert/strict'
import {
  W,
  H,
  START,
  FRAMES,
  move,
  sin,
  cos,
  world,
  replay,
  clearance,
  compile,
  validateDiversity,
  validateTimeline,
} from '@qed/engine'

const fan = { primitive: 'fan', speed: 2, angle: 90, spread: 30, n: 3, every: 20 }
const ring = { primitive: 'ring', speed: 1.5, n: 10, every: 100 }
const score = { family: 'fan', parts: [fan, ring] }
const events = compile(score)
const single = (properties = {}) => [{ ...events[0], x: 100, y: 50, vx: 0, vy: 1, ...properties }]
const idle = Array(FRAMES).fill(START)

test('quarter-wave symmetry, normalization, bounds and diagonal input', () => {
  for (let a = -720; a <= 720; a++) {
    assert.ok(Math.abs(sin(a) ** 2 + cos(a) ** 2 - 1) < 2e-10)
    assert.equal(sin(a), sin(a + 360))
  }
  assert.deepEqual(move([3, 3], -40, -40), [3, 3])
  assert.deepEqual(move([W - 3, H - 3], 20, 20), [W - 3, H - 3])
  let p = START
  for (let i = 1; i <= 10000; i++) {
    const q = move(p, cos(i) * 9, sin(i) * 8)
    assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) <= 4 + 1e-10)
    p = q
  }
  assert.throws(() => move(START, NaN, 0))
  assert.throws(() => move(START, 0, 0, -1))
})

test('the same cursor can restart, scrub backwards and skip ticks', () => {
  const at = world(events)
  for (const t of [0, 20, 399, 1199, 800, 0, 0, 40, 1199]) assert.deepEqual(at(t), world(events)(t))
  assert.throws(() => at(3.1))
  const shot = world(single({ birth: 2, life: 3, spin: 6, angle: 12 }))
  assert.equal(shot(1).length, 0)
  assert.equal(shot(4)[0].rotation, 24)
  assert.equal(shot(5).length, 0)
})

test('exact replay checks start, length, bounds, speed, finite numbers and tangency', () => {
  assert.ok(replay(single(), idle).ok)
  assert.equal(replay(single(), idle.slice(1)).reason, 'length')
  for (const [t, p] of [
    [0, [194, 385]],
    [1, [198, 387]],
    [1, [194, NaN]],
    [1, [195, Infinity]],
    [1, null],
    [1, [194, 386, 1]],
  ]) {
    const result = replay(single(), idle.with(t, p))
    assert.deepEqual(result, { ok: false, reason: 'illegal movement', frame: t })
  }
  const path = idle.map((_, t) => [194, 386 + Math.min(t * 4, 60)])
  assert.deepEqual(replay(single(), path), { ok: false, reason: 'illegal movement', frame: 15 })
  const tangent = single({ x: 200, y: 386 })
  assert.equal(clearance(START, world(tangent)(0)), 0)
  assert.deepEqual(replay(tangent, idle), { ok: false, reason: 'collision', frame: 0 })
  assert.ok(replay(single({ x: 200.00001, y: 386 }), idle).ok)
})

test('timeline validation and resource ceilings fail closed', () => {
  assert.throws(() => validateTimeline([]))
  for (const b of [
    { life: 0 },
    { birth: FRAMES },
    { r: 13 },
    { x: NaN },
    { vy: -10 },
    { kind: 'bad' },
    { part: -1 },
  ])
    assert.throws(() => world(single(b)))
  assert.throws(() => world(events.toReversed()), /birth/)
  assert.throws(() => world(Array(801).fill(events[0]))(0), /live bullet limit/)
  assert.throws(
    () => compile({ ...score, parts: [{ ...fan, every: 1, n: 160 }, ring] }),
    /total bullet limit/,
  )
})

test('family grammar, recent motifs, empty parts and token counterpoint are rejected', () => {
  const spiral = { primitive: 'spiral', n: 6, every: 8, turn: 4, speed: 2 }
  assert.throws(() => compile({ family: 'vortex', parts: [spiral, spiral, ring] }), /one spiral/)
  assert.throws(() => compile({ family: 'rose', parts: [fan, ring] }), /motif/)
  assert.throws(() => compile({ ...score, parts: [fan, spiral] }), /outside family/)
  assert.throws(() => compile(score, [score]), /recent family/)
  assert.throws(
    () => compile(score, [score, { family: 'rose', parts: [] }, { family: 'lattice', parts: [] }]),
    /repeated motif/,
  )
  for (const invalid of [
    { every: 0 },
    { speed: NaN },
    { from: 10, until: 2 },
    { angle: { base: 2 } },
    { spread: 400 },
    { n: 1.5 },
    { extra: 1 },
  ])
    assert.throws(() => compile({ ...score, parts: [{ ...fan, ...invalid }, ring] }))
  assert.throws(() => compile({ ...score, parts: [fan, { ...ring, n: 1, every: 1200 }] }), /25–95/)
  assert.throws(() => validateDiversity({ family: 'constructor', parts: [] }), /unknown family/)
  assert.throws(
    () =>
      compile({
        family: 'curtain',
        parts: [
          { primitive: 'curtain', edge: 'top', gap: 192, width: 400, every: 30, n: 20, speed: 2 },
          { primitive: 'cross', speed: 2, every: 15 },
        ],
      }),
    /empty part/,
  )
})

test('renaming a second spiral or using rotational symmetry cannot bypass the motif check', () => {
  const spiral = { primitive: 'spiral', n: 6, every: 8, turn: 4, speed: 2 }
  assert.throws(
    () => compile({ family: 'vortex', parts: [spiral, { ...spiral, primitive: 'ring', turn: -4 }] }),
    /cadence/,
  )
  assert.throws(() => compile({ family: 'vortex', parts: [{ ...spiral, turn: 60 }, ring] }), /turn/)
  assert.throws(
    () =>
      compile({ family: 'rose', parts: [{ ...ring, primitive: 'petal', lobes: 5, depth: 0.4 }, fan] }),
    /undersampled/,
  )
})
