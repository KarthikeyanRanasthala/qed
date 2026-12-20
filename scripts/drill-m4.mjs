import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { admin, set } from './local-env.mjs'
import { profiles } from './profiles.mjs'
import { diff } from '../apps/web/src/diff.ts'
import { compile, solve, proofHash } from '@qed/engine'
import { interpret } from '../sandbox/interpret.mjs'
const day = new Date().toISOString().slice(0, 10)
const previous = admin('sandboxes:status', { day })
assert(previous.tokenCap > 0 && previous.slots.every((s) => s.state === 'free'))
const save = (data) => writeFileSync('artifacts/m4_drills.json', JSON.stringify(data, null, 2) + '\n')
async function resultsFor(ids) {
  assert(ids.every(Boolean), 'Unexpected rate limit')
  const end = Date.now() + 120000
  while (Date.now() < end) {
    const results = admin('trials:results', { ids })
    if (results.every((r) => r.done)) return results
    await delay(650)
  }
  throw Error('Drill timeout')
}
const data = { utc: new Date().toISOString() }
try {
  const cases = ['repair', 'outage', 'late'].map((test, i) => ({
    profile: profiles[i].profile,
    test,
    renew: true,
  }))
  const [repair, outage, late] = await resultsFor(admin('trials:start', { cases }))
  const [first, second] = repair.attempts
  data.repair = repair
  data.outage = outage
  data.late = late
  save(data)
  assert.equal(first.failure?.reason, 'no-path')
  assert(first.counts && second.status === 'proven')
  const fail = solve(compile(interpret(first.code, repair.family)))
  assert.equal(fail.status, 'REJECTED')
  assert.equal(fail.counterexample.frame, first.failure.frame)
  assert.equal(
    await proofHash(solve(compile(interpret(second.code, repair.family)))),
    repair.attack.hash,
  )
  data.repair.diff = diff(first.code, second.code)
  assert(
    data.repair.diff.some((line) => line.startsWith('− ')) &&
      data.repair.diff.some((line) => line.startsWith('+ ')),
  )
  assert(
    outage.status === 'library' &&
      outage.searched &&
      outage.vectorMatches > 0 &&
      outage.fromVector &&
      outage.fallbackMs >= 20000 &&
      !outage.attack,
  )
  assert(
    late.status === 'library' &&
      late.searched &&
      late.late &&
      late.ms >= 20000 &&
      late.ms < 25000 &&
      late.nextMatchesLate,
  )
  const before = admin('sandboxes:status', { day })
  try {
    set('QED_TOKEN_CAP', '1')
    // Exercise the whole bucket with library selections and no extra paid proofs.
    let last
    const summon = () =>
      admin('trials:start', {
        cases: [{ profile: profiles[0].profile, previous: last, renew: !last }],
      })[0]
    for (let i = 0; i < 12; i++) {
      const id = summon()
      assert.notEqual(id, last)
      const [entry] = await resultsFor([id])
      assert(
        entry.reason === 'budget' &&
          entry.searched &&
          entry.attempts.length === 0 &&
          entry.status === 'library',
      )
      data.budget ??= entry
      last = id
    }
    const denied = summon()
    assert.equal(denied, null)
    data.rateLimit = { admitted: 12, reason: 'rate limit', commission: denied }
    assert.equal(admin('sandboxes:status', { day }).budget.totalReserved, before.budget.totalReserved)
  } finally {
    set('QED_TOKEN_CAP', String(previous.tokenCap))
  }
  console.log('Proven repair, outage fallback, late publication, token budget, rate limit passed')
} finally {
  const { count, running, cpu } = admin('daytona:audit')
  data.after = { count, running, cpu }
  save(data)
  assert.equal(count, 0)
}
