import assert from 'node:assert/strict'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import {
  compile,
  lemmas,
  families,
  kinds,
  primitives,
  motif,
  solve,
  trivialEscapes,
  reconstruct,
  proofHash,
  inside,
  replay,
  gzipRiver,
  decodeRiver,
  IDLE_DEADLINE,
  MAX_RIVER_BYTES,
  FRAMES,
  START,
  fingerprint,
  targetingLift,
} from '@qed/engine'
import expected from './proofs.json' with { type: 'json' }

test('two complete cycles, twelve distinct scores and every render primitive', () => {
  assert.equal(lemmas.length, 12)
  assert.equal(new Set(lemmas.map((l) => motif(l.score))).size, 12)
  for (const family of Object.keys(families)) {
    assert.equal(lemmas.filter((l) => l.score.family === family).length, 2)
    assert.ok(families[family].style)
  }
  const events = lemmas.flatMap((l) => compile(l.score))
  assert.deepEqual(new Set(events.map((b) => b.primitive)), new Set(primitives))
  assert.deepEqual(new Set(events.map((b) => b.kind)), new Set(kinds))
  assert.deepEqual(new Set(events.map((b) => b.color)), new Set(['rose', 'amber']))
  assert.equal(new Set(Object.values(expected)).size, 12)
})

// A second implementation checks collision directly from event birth, without
// world(), clearance(), culling, grid inflation or the verifier's speed test.
function inspect(events, path) {
  let idleHit = null,
    closest = Infinity
  assert.deepEqual(path[0], START)
  for (let t = 0; t < FRAMES; t++) {
    const [x, y] = path[t]
    assert.ok(x >= 3 && x <= 381 && y >= 3 && y <= 445)
    if (t) assert.ok(Math.hypot(x - path[t - 1][0], y - path[t - 1][1]) <= 4)
    for (const b of events) {
      const age = t - b.birth
      if (age < 0) break
      if (age >= b.life) continue
      const u = b.x + age * b.vx,
        v = b.y + age * b.vy
      if (idleHit === null && (u - 194) ** 2 + (v - 386) ** 2 <= (3 + b.r) ** 2) idleHit = t
      const d2 = (u - x) ** 2 + (v - y) ** 2
      if (d2 <= (3 + b.r) ** 2) assert.fail(`independent hit at tick ${t}`)
      closest = Math.min(closest, Math.sqrt(d2) - (3 + b.r))
    }
  }
  return { idleHit, closest }
}

for (const [i, { id, title, score }] of lemmas.entries()) {
  test(`${id} · ${title} · ${score.family}`, async () => {
    assert.equal(id, 'Lemma ' + String(i + 1).padStart(2, '0'))
    const events = compile(
      score,
      lemmas.slice(0, i).map((l) => l.score),
    )
    assert.deepEqual(trivialEscapes(events), [])
    const p = solve(events)
    assert.equal(p.status, 'PROVEN')
    const independent = inspect(events, p.path)
    assert.equal(independent.idleHit, p.idleHit)
    assert.ok(p.idleHit !== null && p.idleHit <= IDLE_DEADLINE)
    assert.ok(independent.closest > 0)
    assert.ok(p.verification.margin > 0)
    assert.equal(p.path.length, 1200)
    assert.equal(p.river.length, 1200 * 112 * 3)
    assert.equal(p.counts.length, 1200)
    for (let t = 0; t < 1200; t++) {
      const [x, y] = p.path[t]
      assert.ok(inside(p.river, t, (x - 2) / 4, (y - 2) / 4))
      assert.ok(p.counts[t] > 0 && p.counts[t] <= 94 * 110)
    }
    assert.ok(p.peak <= 800 && events.length <= 6000)
    const decoded = JSON.parse(JSON.stringify({ events, path: p.path }))
    assert.deepEqual(replay(decoded.events, decoded.path), p.verification)
    assert.equal(p.dangerVec.length, 24)
    const profile = fingerprint(p.path.map((position) => ({ position })))
    assert.equal(targetingLift(profile, p.dangerVec, [p.dangerVec]).lift, 1)
    const bytes = await gzipRiver(p.river)
    assert.equal(MAX_RIVER_BYTES, 150000)
    assert.ok(bytes.length <= MAX_RIVER_BYTES)
    assert.equal(decodeRiver(gunzipSync(bytes)).length, 48 * 56 * 600)
    assert.equal(await proofHash(p), expected[id])
    const again = solve(compile(JSON.parse(JSON.stringify(score))))
    assert.equal(again.status, 'PROVEN')
    assert.equal(await proofHash(again), expected[id])
    assert.deepEqual(await gzipRiver(again.river), bytes)
  })
}

test('all 336 trivial keyboard logs collide in the production referee', () => {
  for (const { score, title } of lemmas) {
    const events = compile(score)
    for (const dx of [-64, 0, 64])
      for (const dy of [-64, 0, 64]) {
        if (!dx && !dy) continue
        for (const duration of dx && dy ? [1199] : [12, 24, 36, 44, 60, 1199]) {
          const log = Array.from({ length: 1199 }, (_, i) => ({
            dx: i < duration ? dx : 0,
            dy: i < duration ? dy : 0,
            focus: false,
          }))
          try {
            // Contact on the final frame returns a verdict, earlier contact
            // rejects the surplus movement samples in a full-length log.
            assert.equal(reconstruct(events, log).cleared, false, title)
          } catch (error) {
            assert.equal(error.message, 'extra input', title)
          }
        }
      }
  }
})

test('Jacquard rejects both historical stationary refuges', () => {
  const score = structuredClone(lemmas[9].score)
  assert.equal(score.parts[1].turn, 1)
  const events = compile(score)
  assert.deepEqual(trivialEscapes(events), [])
  score.parts[1].turn = 0
  const old = solve(compile(score))
  assert.equal(old.reason, 'trivial-escape')
  assert(old.routes.includes('44-tick Right tap then idle'))
  assert(old.routes.includes('holding pointer at center'))
})
