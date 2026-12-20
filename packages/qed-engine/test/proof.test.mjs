import assert from 'node:assert/strict'
import test from 'node:test'
import {
  START,
  FRAMES,
  world,
  clearance,
  replay,
  solve,
  trivialEscapes,
  inside,
  canJoin,
  compile,
  IDLE_DEADLINE,
} from '@qed/engine'

const bullet = {
  x: 194,
  y: 386,
  vx: 0,
  vy: 0,
  birth: 0,
  life: 1,
  r: 3,
  primitive: 'ring',
  kind: 'orb',
  color: 'rose',
  spin: 0,
  angle: 0,
  part: 0,
}

test('idle policy uses the float hitbox and an inclusive 6 s deadline', () => {
  assert.equal(IDLE_DEADLINE, 360)
  for (const [birth, expected] of [
    [359, 'PROVEN'],
    [360, 'PROVEN'],
    [361, 'REJECTED'],
  ]) {
    const p = solve([{ ...bullet, birth }], { allowTrivial: true })
    assert.equal(p.idleHit, birth)
    assert.equal(p.status, expected)
    if (p.status === 'REJECTED') assert.equal(p.reason, 'idle')
  }
  const graze = [{ ...bullet, birth: 100, x: 200.01 }]
  assert.equal(solve(graze).reason, 'idle')
  assert.equal(solve(graze, { allowIdle: true, allowTrivial: true }).status, 'PROVEN')
  assert.equal(solve(graze, { allowIdle: 'true' }).status, 'REJECTED')
  assert.equal(solve([{ ...bullet, birth: 100, x: 200 }], { allowTrivial: true }).status, 'PROVEN')
})

test('idle hit alone does not certify eight holds variable taps and the center pointer', () => {
  const events = [{ ...bullet, birth: 120 }]
  const result = solve(events)
  assert.equal(result.reason, 'trivial-escape')
  assert.equal(new Set(result.routes).size, 29)
  assert.ok(result.routes.includes('holding Right'))
  assert.ok(result.routes.includes('12-tick Left tap then idle'))
  assert.deepEqual(
    trivialEscapes([...events, { ...bullet, x: 146, birth: 121 }]),
    result.routes.filter((r) => r !== '12-tick Left tap then idle'),
  )
})

test('exact first empty forward frontier on spawn and two impenetrable walls', () => {
  const south = Array.from({ length: 96 }, (_, i) => ({
    ...bullet,
    x: i * 4 + 2,
    y: 0,
    vy: 2,
    life: FRAMES,
  }))
  const west = Array.from({ length: 112 }, (_, i) => ({
    ...bullet,
    x: 384,
    y: i * 4 + 2,
    vx: -2,
    birth: 120,
    life: FRAMES,
  }))
  for (const [events, t, count, bounds] of [
    [[bullet], 0, null, null],
    [south, 216, 94, [6, 442, 378, 442]],
    [west, 304, 110, [6, 6, 6, 442]],
  ]) {
    const p = solve(events)
    assert.equal(p.status, 'REJECTED')
    assert.equal(p.reason, 'no-path')
    assert.equal(p.counterexample.frame, t)
    assert.equal(p.counterexample.last?.count ?? null, count)
    assert.deepEqual(p.counterexample.last?.bounds ?? null, bounds)
  }
})

test('seeded random fields produce only replayable certificates or real counterexamples', () => {
  let state = 113
  const next = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % n
  }
  let proven = 0
  for (let trial = 0; trial < 32; trial++) {
    const events = Array.from({ length: 20 + next(100) }, () => ({
      ...bullet,
      x: next(384),
      y: next(448),
      vx: next(7) - 3,
      vy: next(7) - 3,
      birth: next(1100),
      r: next(12) + 1,
      life: next(200) + 1,
    }))
    events.push({ ...bullet, birth: trial % 8 === 0 ? 0 : 120 })
    events.sort((a, b) => a.birth - b.birth)
    const p = solve(events, { allowTrivial: true, inset: trial % 15 })
    if (p.status === 'PROVEN') {
      proven++
      assert.ok(replay(events, p.path).ok)
      assert.equal(p.path.length, 1200)
      assert.deepEqual(p.path[0], START)
      assert.ok(p.verification.margin > 0)
      for (let t = 0; t < 1200; t++) {
        const [x, y] = p.path[t]
        assert.ok(inside(p.river, t, (x - 2) / 4, (y - 2) / 4))
        assert.ok(canJoin(p.river, t, p.path[t]))
      }
    } else {
      assert.equal(p.status, 'REJECTED')
      assert.equal(p.reason, 'no-path')
      assert.equal(p.counterexample.frame, 0)
    }
  }
  assert.equal(proven, 28)
})

test('800 simultaneous bullets with float motion remain replayable', () => {
  const events = Array.from({ length: 800 }, (_, i) => ({
    ...bullet,
    life: 199,
    x: 193 + (i % 17),
    y: 5,
    vy: 2,
    angle: 90,
  }))
  const p = solve(events, { allowTrivial: true })
  assert.equal(p.peak, 800)
  assert.equal(p.status, 'PROVEN')
  assert.ok(replay(events, p.path).ok)
})

test('scalar oracle agrees on all 12,902,400 grid bits, 1,200 counts and 16 danger values', () => {
  const events = compile({
    family: 'vortex',
    parts: [
      { primitive: 'spiral', every: 5, n: 9, turn: 7, speed: 1.65, y: 140 },
      { primitive: 'ring', every: 41, n: 36, turn: 13, speed: 2.1, y: 140 },
    ],
  })
  const p = solve(events)
  assert.equal(p.status, 'PROVEN')
  const n = 96 * 112
  let future = new Uint8Array(n).fill(1),
    present = new Uint8Array(n)
  const unsafe = new Uint8Array(n),
    hits = new Array(16).fill(0)
  for (let t = 1199; t >= 0; t--) {
    unsafe.fill(0)
    for (const b of events) {
      const age = t - b.birth
      if (age < 0 || age >= b.life) continue
      const x = b.x + age * b.vx,
        y = b.y + age * b.vy,
        r = b.r
      if (x < -r || x > 384 + r || y < -r || y > 448 + r) continue
      const iu = Math.floor(x / 4),
        iv = Math.floor(y / 4)
      for (let v = Math.max(0, iv - 5); v <= Math.min(111, iv + 5); v++)
        for (let u = Math.max(0, iu - 5); u <= Math.min(95, iu + 5); u++)
          if ((4 * u + 2 - x) ** 2 + (4 * v + 2 - y) ** 2 <= (r + 7) ** 2) unsafe[96 * v + u] = 1
    }
    let count = 0
    for (let v = 0; v < 112; v++)
      for (let u = 0; u < 96; u++) {
        const i = v * 96 + u
        hits[Math.floor(v / 28) * 4 + Math.floor(u / 24)] += unsafe[i]
        present[i] =
          !unsafe[i] &&
          u > 0 &&
          u < 95 &&
          v > 0 &&
          v < 111 &&
          (future[i] || future[i - 96] || future[i + 96] || future[i + 1] || future[i - 1])
            ? 1
            : 0
        if (Boolean(present[i]) !== inside(p.river, t, u, v))
          assert.fail(`mismatch at (${u},${v}) on frame ${t}`)
        count += present[i]
      }
    assert.equal(p.counts[t], count)
    ;[present, future] = [future, present]
  }
  assert.deepEqual(
    hits.map((x) => x / (24 * 28 * 1200)),
    p.dangerVec.slice(0, 16),
  )
  assert.equal(p.dangerVec.length, 24)
  assert.ok(p.dangerVec.every((v) => v >= 0 && v <= 1))
  const at = world(events)
  for (let t = 0; t <= p.idleHit; t++) assert.equal(clearance(START, at(t)) <= 0, t === p.idleHit)
})
