// Re-run the saved cohort offline with the browser's single-player loop.
// This deliberately does not call the prover or its multi-route evaluator.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { compile, lemmas, FRAMES, IDLE_DEADLINE } from '@qed/engine'
import { Run, quantize } from '../apps/web/src/run.ts'

const { results, profiles, started } = JSON.parse(readFileSync('artifacts/m4_architect.json'))
assert.equal(results.length, 30)
const idle = quantize(0, 0, false)
function inspect({ title, score }) {
  const events = compile(score)
  function hit(input, ticks) {
    const run = new Run(events)
    for (let i = 0; i < FRAMES - 1 && !run.result; i++)
      run.advance(typeof input === 'function' ? input(run.point) : i < ticks ? input : idle)
    assert.equal(run.result, 'hit', JSON.stringify({ title, input, ticks }))
    return run.tick
  }
  const idleHit = hit(idle, 0)
  assert(idleHit <= IDLE_DEADLINE)
  const centerHit = hit(([x, y]) => quantize(192 - x, 224 - y, false), FRAMES)
  const holds = {},
    taps = {}
  for (const [y, vertical] of [
    [-4, 'N'],
    [0, ''],
    [4, 'S'],
  ]) {
    for (const [x, horizontal] of [
      [-4, 'W'],
      [0, ''],
      [4, 'E'],
    ]) {
      if (!x && !y) continue
      const dir = vertical + horizontal,
        move = quantize(x, y, false)
      holds[dir] = hit(move, FRAMES - 1)
      if (!x || !y) taps[dir] = Object.fromEntries([12, 24, 36, 44, 60].map((n) => [n, hit(move, n)]))
    }
  }
  assert.equal(Object.keys(holds).length, 8)
  assert.equal(Object.keys(taps).length, 4)
  const rose = events.filter((b) => b.color === 'rose').length
  return { title, idleHit, centerHit, holds, taps, rose, amber: events.length - rose }
}
const seeds = lemmas.map(inspect)
const personal = results
  .filter((r) => r.attack)
  .map((r) => ({ profile: profiles[r.profile].name, ...inspect(r.attack) }))
const counts = {
  seeds: seeds.length,
  personal: personal.length,
  bothColors: personal.filter((r) => r.rose && r.amber).length,
  heldOrTapped: (seeds.length + personal.length) * 28,
  centerHolds: seeds.length + personal.length,
  survived: 0,
}
writeFileSync(
  'artifacts/launch_routes.json',
  JSON.stringify({ started, counts, seeds, personal }, null, 2) + '\n',
)
console.log(counts)
