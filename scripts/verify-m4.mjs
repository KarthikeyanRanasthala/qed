import assert from 'node:assert/strict'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { admin, localURL } from './local-env.mjs'
import { profiles } from './profiles.mjs'
import {
  compile,
  solve,
  proofHash,
  replay,
  gzipRiver,
  motif,
  lemmas,
  targetingLift,
  trivialEscapes,
} from '@qed/engine'
import { interpret } from '../sandbox/interpret.mjs'
import { targeting, novelty } from '../convex/mastra/scorers.ts'
localURL()
mkdirSync('artifacts', { recursive: true })
const write = (name, data) =>
  writeFileSync('artifacts/m4_' + name + '.json', JSON.stringify(data, null, 2) + '\n')
const day = new Date().toISOString().slice(0, 10)
const usage = () => admin('sandboxes:status', { day }).budget
const initial = usage() ?? { cpuSeconds: 0 }
const results = [],
  seeds = lemmas.map((l) => solve(compile(l.score)).dangerVec)
const record = {
  started: new Date().toISOString(),
  model: 'anthropic/claude-sonnet-5-5',
  profiles,
  results,
}
const past = [[], [], []],
  assigned = [[], [], []]
const summary = () => {
  const good = results.filter((r) => r.attack)
  const times = results.map((s) => s.ms ?? Infinity).sort((a, b) => a - b)
  const p = (q) => times[Math.ceil(times.length * q) - 1]
  const mean = (key) => good.reduce((sum, r) => sum + r.attack[key], 0) / good.length
  return {
    uniqueTitles: new Set(good.map((r) => r.attack.title)).size,
    trivialEscapes: good.reduce((n, r) => n + r.escapes.length, 0),
    firstDraft: good.filter((r) => r.attempts.length === 1).length,
    total: results.length,
    accepted: good.length,
    rate: good.length / results.length,
    p50Ms: p(0.5),
    p90Ms: p(0.9),
    nullLatency: 'infinite',
    fullColdP50Ms: results
      .map((r) => (r.ms === null ? Infinity : r.ms + r.preheatMs))
      .sort((a, b) => a - b)[Math.ceil(times.length * 0.5) - 1],
    fullColdP90Ms: results
      .map((r) => (r.ms === null ? Infinity : r.ms + r.preheatMs))
      .sort((a, b) => a - b)[Math.ceil(times.length * 0.9) - 1],
    meanQuadrantLift: mean('quadrantLift'),
    meanCosineLift: mean('lift'),
    families: [...new Set(good.map((r) => r.family))],
    repairs: good.filter((r) => r.attempts.some((d) => d.status === 'rejected')).length,
    tokens: results.reduce((n, r) => n + (r.tokens ?? 0), 0),
  }
}
async function wait(check, timeout = 110000) {
  const end = Date.now() + timeout
  for (;;) {
    const result = check()
    if (result) return result
    if (Date.now() >= end) throw Error('Timed out waiting for worker')
    await sleep(550)
  }
}
async function inspect(i, r) {
  const h = assigned[i]
  assert(!h.slice(-2).includes(r.family))
  h.push(r.family)
  if (h.length === 6) assert.equal(new Set(h).size, 6)
  if (!r.attack) {
    assert.equal(r.ms, null)
    return
  }
  const a = r.attack,
    profile = profiles[i].profile
  const score = JSON.parse(JSON.stringify(interpret(a.source, r.family)))
  assert.deepEqual(score, a.score)
  assert(r.ms <= 25000 && r.attempts.length <= 3)
  assert(!past[i].slice(-6).some((p) => motif(p.score) === motif(score)))
  const events = compile(score),
    p = solve(events)
  assert.equal(p.status, 'PROVEN')
  r.escapes = trivialEscapes(events)
  assert.deepEqual(r.escapes, [])
  assert(replay(events, p.path).ok && p.idleHit !== null && p.idleHit <= 360)
  assert.equal(await proofHash(p), a.hash)
  assert(score.parts.filter((p) => p.primitive === 'spiral').length <= 1)
  const target = targeting(profile, p.dangerVec, seeds),
    distance = novelty(score, p, past[i])
  assert.equal(target.lift, targetingLift(profile, p.dangerVec, seeds).lift)
  assert.equal(target.quadrantLift, a.quadrantLift)
  assert.equal(distance, a.novelty)
  assert(distance >= 0.2 && target.lift > 1)
  Object.assign(r, {
    margin: p.verification.margin,
    peak: p.peak,
    peakFrame: p.peakFrame,
    idleHit: p.idleHit,
    riverBytes: (await gzipRiver(p.river)).length,
    validated: true,
  })
  assert(r.riverBytes <= 150000)
  past[i].push({ score, peak: p.peak })
}
async function gate() {
  const before = admin('daytona:audit')
  assert.equal(before.count, 0)
  let previous = []
  // Resume only at a round boundary, with the same anonymous deployment and
  // exact prior three commissions. Never re-roll a dispatched commission.
  if (process.argv.includes('--resume')) {
    const saved = JSON.parse(readFileSync('artifacts/m4_architect.json'))
    assert.deepEqual(saved.profiles, profiles)
    assert.equal(saved.model, record.model)
    assert(saved.results.length >= 3 && saved.results.length < 30 && saved.results.length % 3 === 0)
    const last = JSON.parse(
      execFileSync(
        'node_modules/.bin/convex',
        ['data', 'commissions', '--limit', '3', '--format', 'json'],
        {
          encoding: 'utf8',
          env: { ...process.env, CONVEX_AGENT_MODE: 'anonymous' },
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      ),
    ).reverse()
    previous = last.map((row) => row._id)
    const rows = admin('trials:results', { ids: previous })
    for (const [i, r] of saved.results.entries()) {
      assert.equal(r.profile, i % 3)
      assert.equal(r.round, 1 + Math.floor(i / 3))
      await inspect(r.profile, r)
      results.push(r)
    }
    const original = results
      .slice(-3)
      .map(
        ({
          round,
          profile,
          preheatMs,
          escapes,
          idleHit,
          margin,
          peak,
          peakFrame,
          riverBytes,
          validated,
          ...row
        }) => row,
      )
    assert.deepEqual(rows, original)
    record.started = saved.started
    record.rateLimit = saved.rateLimit
    record.resumedAfter = results.length
    console.log('Verified checkpoint', results.length)
  }
  for (let round = results.length / 3; round < 10; round++) {
    // Four independent synthetic sessions per profile respect three commissions per player per hour.
    // Carry the bag and actual last six successful patterns across the session boundaries.
    const cases = profiles.map(({ profile }, i) => ({
      profile,
      previous: previous[i],
      renew: round % 3 === 0,
    }))
    // Claim each warm worker before requesting another idle reservation.
    const ids = [],
      heating = []
    for (const entry of cases) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        await wait(() =>
          admin('sandboxes:status', { day }).slots.some(
            (s) => s.slot.startsWith('prove') && s.state === 'free',
          ),
        )
        const owners = admin('trials:start', { cases: [entry], warm: true })
        const ms = await wait(() => admin('trials:heat', { owners })[0])
        if (ms < 0 && attempt === 1) continue
        assert(ms > 0, 'Warm worker expired before commission')
        heating.push(ms)
        ids.push(...admin('trials:commission', { owners }))
        break
      }
    }
    const rows = await wait(() => {
      const rows = admin('trials:results', { ids })
      return rows.every((r) => r.done) && rows
    })
    write('round_' + round, rows)
    for (const [i, r] of rows.entries()) {
      await inspect(i, r)
      results.push({ ...r, round: round + 1, profile: i, preheatMs: heating[i] })
      console.log(
        round + 1,
        profiles[i].name,
        r.family,
        r.ms ?? 'infinity',
        r.attempts.length,
        r.attack?.quadrantLift.toFixed(2) ?? r.reason,
      )
    }
    previous = ids
    record.summary = summary()
    write('architect', record)
    if (round === 2) {
      const [id] = admin('trials:start', { cases: [{ ...cases[0], renew: false, previous: ids[0] }] })
      assert.equal(id, null)
      record.rateLimit = { reason: 'rate limit', commission: null }
    }
  }
  const end = usage()
  record.usage = process.argv.includes('--resume')
    ? { dailyVCPUSeconds: end.cpuSeconds, peak: end.peak }
    : { vCPUSeconds: end.cpuSeconds - initial.cpuSeconds, peak: end.peak }
  record.summary = summary()
  write('architect', record)
  console.log(record.summary)
  const s = record.summary
  assert(
    s.uniqueTitles === s.accepted &&
      s.trivialEscapes === 0 &&
      s.accepted >= 18 &&
      s.p50Ms <= 15000 &&
      s.p90Ms <= 20000 &&
      s.meanQuadrantLift >= 1.5 &&
      s.families.length === 6,
  )
}
try {
  await gate()
} finally {
  const { count, cpu, running, states, hash, image } = admin('daytona:audit')
  write('inventory', { utc: new Date().toISOString(), count, cpu, running, states, hash, image })
  assert.equal(count, 0)
}
