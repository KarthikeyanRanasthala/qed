import test from 'node:test'
import assert from 'node:assert/strict'
import { fingerprint, cosine, matchVector, targetingLift } from '@qed/engine'

test('raw spatial fractions and all eight overlapping habits', () => {
  const v = fingerprint(
    [
      [20, 30],
      [24, 30],
      [20, 30],
      [20, 31],
    ].map((position, i) => ({ position, focus: i > 1 })),
  )
  assert.equal(v.length, 24)
  assert.deepEqual(v.slice(0, 16), [1, ...Array(15).fill(0)])
  assert.deepEqual(v.slice(16), [0.25, 0.5, 0.5, 0.5, 0.25, 0.25, 1, 1])
  const cells = Array.from({ length: 16 }, (_, i) => ({
    position: [(i % 4) * 96 + 48, Math.floor(i / 4) * 112 + 56],
  }))
  assert.deepEqual(fingerprint(cells).slice(0, 16), Array(16).fill(1 / 16))
  assert.throws(() => fingerprint([]))
  assert.throws(() => fingerprint([{ position: [NaN, 4] }]))
})

test('cosine lift measures alignment relative to a fixed library', () => {
  const a = Array(24).fill(0),
    b = a.with(3, 1),
    c = a.with(4, 1)
  assert.deepEqual(targetingLift(b, b, [b, c]), { similarity: 1, baseline: 0.5, lift: 2 })
  assert.equal(targetingLift(b, c, [b, c]).lift, 0)
  assert.equal(targetingLift(b, b, [a]).lift, null)
  assert.equal(cosine(b, c), 0)
  assert.ok(Math.abs(cosine(b, b.with(4, 1)) - Math.SQRT1_2) < 1e-14)
  assert.throws(() => matchVector(b.with(5, NaN)))
  assert.throws(() => cosine([], a))
  assert.throws(() => targetingLift(b, c, []))
})
