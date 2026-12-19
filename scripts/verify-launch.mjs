// Run before commissions on a freshly seeded, anonymous database.
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync } from 'node:fs'
import { api } from '../convex/_generated/api.js'
import { compile, solve, lemmas, trivialEscapes, reconstruct, decodeInputs } from '@qed/engine'
import { admin, set } from './local-env.mjs'
import { client, player, submission, waitFor } from './replay-case.mjs'
import { profiles } from './profiles.mjs'
const day = new Date().toISOString().slice(0, 10)
const ledger = () => admin('sandboxes:status', { day })
const initial = ledger()
assert(initial.tokenCap > 0 && initial.slots.every((s) => s.state === 'free'))
const burstOnly = process.argv.includes('--burst')
if (!burstOnly) assert.equal((await client.query(api.lemma.list, {})).length, 12)
const report = {
  utc: new Date().toISOString(),
  seeds: lemmas.map(({ score, title }) => {
    const events = compile(score),
      p = solve(events)
    assert.equal(p.status, 'PROVEN')
    assert(p.idleHit !== null && p.idleHit <= 360)
    const escapes = trivialEscapes(events)
    assert.deepEqual(escapes, [])
    return { title, idleHit: p.idleHit, margin: p.verification.margin, escapes }
  }),
}
const save = () => writeFileSync('artifacts/launch.json', JSON.stringify(report, null, 2) + '\n')
if (burstOnly) {
  const baseline = JSON.parse(readFileSync('artifacts/launch.json'))
  assert.deepEqual(baseline.seeds, report.seeds)
  report.fallbacks = baseline.fallbacks
  report.vectorCheckedAt = baseline.vectorCheckedAt ?? baseline.utc
} else {
  set('QED_EVOLVE', '0')
  set('QED_DRILLS', '1')
  try {
    set('QED_TOKEN_CAP', '1')
    const ids = admin('trials:start', {
      cases: profiles.map(({ profile }) => ({ profile, renew: true })),
    })
    const rows = await waitFor(() => {
      const r = admin('trials:results', { ids })
      return r.every((s) => s.done) && r
    })
    report.fallbacks = rows.map(({ status, selected, reason, vectorMatches, fromVector }) => {
      assert(
        status === 'library' &&
          reason === 'budget' &&
          fromVector &&
          vectorMatches === 12 &&
          selected <= 12,
      )
      return { status, reason, selected, vectorMatches, fromVector }
    })
    console.log('Fresh vector matches', report.fallbacks)
    save()
  } finally {
    set('QED_TOKEN_CAP', String(initial.tokenCap))
    set('QED_DRILLS', '0')
  }
}
const paper = () => client.query(api.lemma.paper, { number: 1 })
const before = await paper()
const players = await Promise.all(Array.from({ length: 17 }, () => player()))
const claims = await Promise.all(players.map(({ token }) => submission(token, 1, true)))
const samples = claims.map((c) =>
  reconstruct(compile(lemmas[0].score), decodeInputs(c.inputs, c.nonce, c.proofHash)),
)
const time = async (c) => {
  const start = performance.now()
  await client.mutation(api.runs.submit, c, { skipQueue: true })
  return Math.round((performance.now() - start) * 10) / 10
}
const latencies = await Promise.all(claims.map(time))
for (const [i, { token, nonce }] of claims.entries()) {
  const r = await client.query(api.runs.status, { token, nonce })
  assert.equal(r.verified, 'ok')
  assert.equal(r.survivedFrames, samples[i].survivedFrames)
  assert.deepEqual((await client.query(api.players.me, { token })).fingerprint, samples[i].fingerprint)
}
const after = await waitFor(async () => {
  const p = await paper()
  return p.kills === before.kills + 17 && p
})
assert.equal(after.kills - before.kills, 17)
assert.equal(after.leaders.length, 5)
latencies.sort((a, b) => a - b)
report.deaths = {
  concurrent: 17,
  verified: 17,
  leaderCount: after.leaders.length,
  p50Ms: latencies[8],
  p90Ms: latencies[15],
  maxMs: latencies.at(-1),
  mutationRoundTripMs: latencies,
}
console.log(report.deaths)
save()
// A queued first-death warm-up can start after the HTTP replies return.
// Leave the pool clear for the next live integration suite.
await new Promise((resolve) => setTimeout(resolve, 26000))
await waitFor(() => ledger().slots.every((s) => s.state === 'free'))
assert.equal(admin('daytona:audit').count, 0)
