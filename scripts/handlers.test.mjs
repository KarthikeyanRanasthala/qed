import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { calculateRateLimit } from '@convex-dev/rate-limiter'
import { profiles } from './profiles.mjs'
import { compile, encodeInputs, lemmas, solve, proofHash, gzipRiver, CELL } from '@qed/engine'

// Load the registered Convex handlers with their normal extensionless imports.
// No backend, network, deployment credentials or live component workers.
const root = new URL('../convex/', import.meta.url).href
const hooks = registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && ctx.parentURL?.startsWith(root))
      for (const ext of ['.ts', '.js'])
        if (existsSync(new URL(spec + ext, ctx.parentURL))) return next(spec + ext, ctx)
    return next(spec, ctx)
  },
})
const runs = await import('../convex/runs.ts')
const { arrangements, brief, targetingHint } = await import('../convex/mastra/brief.ts')
const sandboxes = await import('../convex/sandboxes.ts')
const { sizes } = await import('../convex/capacity.ts')
const commission = await import('../convex/commission.ts')
const { sha } = await import('../convex/players.ts')
const { limits, ranks, verifyPool, proverPool } = await import('../convex/components.ts')
hooks.deregister()
test('the Architect sees fresh combinations without prescribing shot geometry', () => {
  assert.deepEqual(arrangements('fan', ['petal+ring+ring']), [])
  const options = arrangements('fan', ['fan+ring+ring'])
  assert.equal(options.length, 13)
  assert(!options.includes('fan+ring+ring'))
  assert(options.includes('fan+rain+ring') && options.includes('fan+fan+ring+ring'))
  const vortex = arrangements('vortex', ['rain+ring+spiral'])
  assert(vortex.length > 1)
  for (const option of vortex) {
    assert.equal(option.split('+').filter((p) => p === 'spiral').length, 1)
    assert.notEqual(option.split('+').sort().join('+'), 'rain+ring+spiral')
  }
})
test('weaver fans point into the favored inner tile in each quadrant without wall guidance', () => {
  for (const [index, tile, bearing] of [
    [5, '(144,168)', 225],
    [6, '(240,168)', 315],
    [9, '(144,280)', 135],
    [10, '(240,280)', 45],
  ]) {
    const profile = Array(24).fill(0)
    profile[index] = 1
    const { message } = brief('fan', profile, [], 0)
    assert(message.includes(tile) && message.includes(bearing + ' degrees'))
    assert.match(message, /life:110 on every fan/)
    assert.doesNotMatch(message, /nearest edge/)
  }
  for (const i of [0, 2]) assert.match(brief('fan', profiles[i].profile, [], 0).message, /nearest edge/)
})

test('weaver curtains keep their reach and roses can cover spawn without an extra volley', () => {
  const profile = profiles[1].profile
  const curtain = brief('curtain', profile, [], 0).message
  assert.match(curtain, /single sustained curtain/)
  assert.match(curtain, /cross with every:12/)
  assert.doesNotMatch(curtain, /Shorten ONLY the primary/)
  const rose = brief('rose', profile, ['petal+petal+ring+ring'], 0, ['Glass Pollen']).message
  assert.match(rose, /downward spoke/)
  assert.doesNotMatch(rose, /until:1/)
  assert(rose.includes('Glass Pollen') && rose.includes('petal+petal+ring+ring'))
})

test('near misses keep center aim while stronger misses and edge players retain relocation advice', () => {
  const center = profiles[1].profile
  for (const lift of [0.95, 0.982, 0.988, 0.998, 0.999]) {
    const hint = targetingHint(center, lift)
    assert.match(hint, /aim centered/)
    assert.match(hint, /Lengthen.*reducing every/)
    assert.doesNotMatch(hint, /Move local emitters/)
  }
  for (const lift of [null, 0.949, 1]) assert.match(targetingHint(center, lift), /Move local emitters/)
  for (const { profile } of [profiles[0], profiles[2]]) {
    assert.match(targetingHint(profile, 0.998), /Move local emitters/)
    assert.doesNotMatch(brief('fan', profile, [], 0).message, /life:110/)
    assert.doesNotMatch(brief('curtain', profile, [], 0).message, /every:12/)
  }
})

const token = 'e'.repeat(64),
  nonce = '1'.repeat(32),
  hash = 'a'.repeat(64)
const fingerprint = [1, ...Array(23).fill(0)]
const encoded = encodeInputs([{ dx: 0, dy: 0, focus: false }], nonce, hash)
const claim = {
  token,
  nonce,
  number: 1,
  version: 'QED1',
  proofHash: hash,
  claimedFrames: 1,
  claimedClear: false,
  inputs: encoded,
}
const clear = { cleared: true, survivedFrames: 1200, fingerprint }
const success = (returnValue) => ({ kind: 'success', returnValue })

async function fixture(t) {
  const tables = {
    players: [],
    attacks: [],
    runs: [],
    owners: [],
    commissions: [],
    budget: [],
    firstClears: [],
    sequences: [],
    drafts: [],
    sandboxes: [],
  }
  const queued = [],
    limitsSeen = [],
    files = []
  const db = {
    get: (name, id) => tables[name].find((row) => row._id === id),
    insert(name, fields) {
      const id = name + tables[name].length
      tables[name].push({ _id: id, ...fields })
      return id
    },
    patch(name, id, fields) {
      const rows = tables[name],
        i = rows.findIndex((r) => r._id === id)
      assert(i >= 0)
      rows[i] = { ...rows[i], ...fields }
    },
    query(name) {
      let rows = [...tables[name]]
      return {
        withIndex(index, fn) {
          const q = {
            eq(key, value) {
              rows = rows.filter((r) => r[key] === value)
              return q
            },
            gt(key, value) {
              rows = rows.filter((r) => r[key] > value)
              return q
            },
          }
          fn?.(q)
          return this
        },
        order(dir) {
          if (dir === 'desc') rows.reverse()
          return this
        },
        take(n) {
          return rows.slice(0, n)
        },
        unique() {
          assert(rows.length <= 1)
          return rows[0] ?? null
        },
        first() {
          return rows[0] ?? null
        },
      }
    },
  }
  const ctx = {
    db,
    storage: { store: (blob) => String(files.push(blob)) },
    scheduler: { runAt: () => {}, runAfter: t.mock.fn() },
  }
  t.mock.method(ranks, 'insert', async () => {})
  t.mock.method(limits, 'limit', async (_, key, options) => {
    limitsSeen.push({ key, options })
    return { ok: true }
  })
  t.mock.method(limits, 'check', async () => ({ ok: true }))
  for (const pool of [verifyPool, proverPool])
    t.mock.method(pool, 'enqueueAction', async (_, fn, args, options) => {
      queued.push({ args, options })
      return 'job' + queued.length
    })
  const player = db.insert('players', {
    sessionHash: await sha(token),
    recent: [],
    fingerprint,
    samples: 2,
    deaths: 2,
  })
  const attack = db.insert('attacks', {
    code: JSON.stringify(lemmas[0].score),
    title: lemmas[0].title,
    number: 1,
    proofHash: hash,
    version: 'QED1',
    status: 'proven',
  })
  const run = db.insert('runs', {
    player,
    attack,
    verified: 'pending',
    nonce,
    version: 'QED1',
    proofHash: hash,
    workId: 'initial',
    claimedClear: true,
    claimedFrames: 1200,
  })
  const row = () => db.get('runs', run)
  const settle = (result, workId = row().workId) =>
    runs.settle._handler(ctx, { context: { run }, result, workId })
  return { ctx, db, tables, player, attack, run, row, settle, queued, files, limitsSeen }
}

for (const [conflict, description] of [
  [null, 'playing while waiting can settle a run and still publish the personal boss'],
  ['repeated motif', 'a newly played identical motif still blocks publication'],
  ['repeated title', 'publication rejects a plural variant of a recently published title'],
])
  test(description, async (t) => {
    const { db, ctx, settle, player, attack, files } = await fixture(t)
    const score = lemmas[conflict === 'repeated motif' ? 0 : 1].score
    const events = compile(score),
      proof = solve(events)
    const river = await gzipRiver(proof.river)
    const lease = db.insert('sandboxes', { generation: 1, state: 'leased' })
    const owner = db.insert('owners', { lease, generation: 1, player })
    const id = db.insert('commissions', {
      player,
      history: [],
      owner,
      status: 'proving',
      version: 'QED1',
      family: score.family,
      draftCount: 1,
      deadline: Date.now() + 20000,
    })
    db.patch('owners', owner, { commission: id })
    db.insert('sequences', { key: 'lemma', next: 13 })
    const draft = db.insert('drafts', {
      commission: id,
      status: 'proving',
      ordinal: 1,
      code: conflict === 'repeated title' ? '// WILD ROSES' : '// Counterpoint',
    })
    await settle(success(clear))
    assert.deepEqual(db.get('players', player).recent, [attack])
    const result = await commission.publish._handler(ctx, {
      commission: id,
      draft,
      scoreJson: JSON.stringify(score),
      hash: await proofHash(proof),
      dangerVec: proof.dangerVec,
      timeline: new TextEncoder().encode(JSON.stringify(events)).buffer,
      witness: Uint16Array.from(proof.path.flat()).buffer,
      countBytes: proof.counts.buffer,
      river: Uint8Array.from(river).buffer,
      proof: {
        frames: 1200,
        marginPx: proof.verification.margin,
        closest: proof.verification.closest,
        narrowest: proof.narrowest.cells * CELL,
        narrowestFrame: proof.narrowest.frame,
        peak: proof.peak,
        idleHit: proof.idleHit,
        riverBytes: river.length,
        elapsedMs: 100,
      },
      targeting: 0.9,
      baseline: 0.6,
      lift: 1.5,
      quadrant: 0,
      quadrantLift: 2,
      novelty: 0.4,
    })
    if (conflict) {
      assert.equal(result, conflict)
      assert.equal(db.query('sequences').first().next, 13)
      assert.equal(files.length, 0)
      return
    }
    assert.equal(result, null)
    const c = db.get('commissions', id)
    assert.equal(c.status, 'ready')
    assert.equal(db.get('players', player).next, c.selected)
    assert.equal(db.get('attacks', c.selected).author, 'architect')
    assert.equal(files.length, 4)
  })

test('one idle hold lasts 25 seconds and a real commission can claim it across players', async (t) => {
  const { db, ctx, player, tables, queued } = await fixture(t)
  const other = db.insert('players', { recent: [], fingerprint, deaths: 2 })
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 18) })
  Object.assign(process.env, {
    QED_CPU_CAP: '54000',
    QED_TOKEN_CAP: '550000',
    DAYTONA_API_KEY: 'fixture',
    QED_OWNER: 'fixture',
  })
  const hold = await commission.reserve(ctx, db.get('players', player), true)
  const p = db.get('players', other)
  assert.equal(await commission.reserve(ctx, p, true), null)
  assert.equal(db.get('owners', hold).expires, Date.now() + 25000)
  const { id } = await commission.request(ctx, p, nonce)
  assert.equal(db.get('owners', hold).commission, id)
  assert.equal(db.get('owners', hold).player, other)
  assert.equal(db.get('players', player).owner, undefined)
  assert.equal(db.get('players', other).owner, hold)
  assert.equal(tables.budget[0].tokensReserved, 15000)
  assert.equal(queued.length, 1)
  const next = await commission.reserve(ctx, db.get('players', player), true)
  assert(next && next !== hold)
  t.mock.timers.tick(25001)
  assert.equal(await commission.job._handler(ctx, { owner: next }), null)
})

test('infra errors back off without losing pending claims or engraving stale callbacks', async (t) => {
  const { settle, queued, row, tables, run } = await fixture(t)
  const failed = { kind: 'failed', error: 'Inventory unavailable' }
  await settle(failed)
  assert.equal(row().verified, 'pending')
  assert.deepEqual(queued[0].args, { run })
  assert(queued[0].options.runAfter > 0)
  await settle(success(clear), 'initial')
  assert.equal(tables.firstClears.length, 0)
  await settle(failed)
  assert(queued[1].options.runAfter > queued[0].options.runAfter)
  await settle(success(clear))
  await settle(success(clear))
  assert.equal(row().verified, 'ok')
  assert.equal(tables.firstClears.length, 1)
})
test('exhausted backoff preserves the claim and permits a single owner retry', async (t) => {
  const { ctx, settle, queued, row } = await fixture(t)
  for (let i = 0; i < 10 && row().workId; i++)
    await settle({ kind: 'failed', error: 'CPU allowance unavailable' })
  assert.equal(row().verified, 'pending')
  assert(!row().workId && queued.length > 0 && queued.length < 10)
  const before = queued.length
  await runs.retry._handler(ctx, { token, nonce })
  await runs.retry._handler(ctx, { token, nonce })
  assert.equal(queued.length, before + 1)
  await settle(success(clear))
  assert.equal(row().verified, 'ok')
})
test('invalid replay verdict and mismatched result remain permanent failures', async (t) => {
  const { settle, row, queued, db, run } = await fixture(t)
  for (const verdict of [null, { ...clear, cleared: false }, { ...clear, survivedFrames: 1199 }]) {
    db.patch('runs', run, { verified: 'pending' })
    await settle(success(verdict))
    assert.equal(row().verified, 'failed')
    assert.equal(row().failure, 'invalid replay')
  }
  assert.equal(queued.length, 0)
})
test('malformed, misbound and wrong-duration input logs never reach storage or the pool', async (t) => {
  const { ctx, tables, queued, files, limitsSeen } = await fixture(t)
  tables.runs.length = 0
  for (const offset of [0, 4, 21, 52, 54, 56, 58, 60]) {
    const inputs = encoded.slice()
    new Uint8Array(inputs)[offset] = 255
    await assert.rejects(runs.submit._handler(ctx, { ...claim, inputs }))
  }
  await assert.rejects(runs.submit._handler(ctx, { ...claim, inputs: encoded.slice(0, -1) }))
  await assert.rejects(runs.submit._handler(ctx, { ...claim, claimedFrames: 1200, claimedClear: true }))
  assert.deepEqual([tables.runs.length, files.length, queued.length, limitsSeen.length], [0, 0, 0, 0])
})
test('valid submissions charge player and global quotas exactly once per nonce', async (t) => {
  const { ctx, tables, queued, limitsSeen } = await fixture(t)
  tables.runs.length = 0
  const clearClaim = {
    ...claim,
    claimedFrames: 1200,
    claimedClear: true,
    inputs: encodeInputs(Array(1199).fill({ dx: 0, dy: 0, focus: false }), nonce, hash),
  }
  const first = await runs.submit._handler(ctx, clearClaim)
  assert.equal(await runs.submit._handler(ctx, clearClaim), first)
  assert.equal(queued.length, 1)
  assert.deepEqual(
    limitsSeen.map((r) => r.key),
    ['submit', 'submitRun'],
  )
  assert(!limitsSeen[1].options.key && limitsSeen[1].options.throws)
})

test('a spent daily allowance defers pending work until the next UTC day', async (t) => {
  const { db, settle, row, queued } = await fixture(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 18, 22) })
  process.env.QED_CPU_CAP = '54000'
  db.insert('budget', { day: '2026-12-18', cpuSeconds: 53800 })
  await settle({ kind: 'failed', error: 'CPU allowance unavailable' })
  assert.equal(row().verified, 'pending')
  assert.equal(queued[0].options.runAfter, 2 * 3600 * 1000)
})

test('death checks physics and commits once without a verify slot, even on redelivery', async (t) => {
  const { ctx, tables, player, db, queued, limitsSeen, files } = await fixture(t)
  tables.runs.length = 0
  const idle = { dx: 0, dy: 0, focus: false }
  const run = (ticks) => ({
    ...claim,
    claimedFrames: ticks,
    inputs: encodeInputs(Array(ticks).fill(idle), nonce, hash),
  })
  await assert.rejects(runs.submit._handler(ctx, run(99)), /incomplete/)
  await assert.rejects(runs.submit._handler(ctx, run(101)), /extra input/)
  assert.equal(files.length, 0)
  const id = await runs.submit._handler(ctx, run(100))
  assert.equal(await runs.submit._handler(ctx, run(100)), id)
  const result = db.get('runs', id)
  assert.equal(result.verified, 'ok')
  assert.equal(result.survivedFrames, 100)
  assert.equal(result.cleared, false)
  assert.equal(result.fingerprint.length, 24)
  assert.equal(result.fingerprint[14], 1)
  assert.equal(db.get('players', player).samples, 103)
  assert.equal(db.get('players', player).deaths, 3)
  assert.equal(tables.firstClears.length, 0)
  assert.equal(ctx.scheduler.runAfter.mock.callCount(), 1)
  t.mock.method(ranks, 'insertIfDoesNotExist', async () => {})
  await runs.rankDeath._handler(ctx, { run: id })
  assert.equal(ranks.insertIfDoesNotExist.mock.callCount(), 1)
  assert.equal(queued.length, 0)
  assert.equal(limitsSeen.at(-1).key, 'submitDeath')
})
test('a second death schedules one automatic commission without waiting for provision', async (t) => {
  const { ctx, db, tables, player, queued } = await fixture(t)
  tables.runs.length = 0
  db.patch('players', player, { deaths: 1 })
  const inputs = encodeInputs(Array(100).fill({ dx: 0, dy: 0, focus: false }), nonce, hash)
  for (let i = 0; i < 2; i++) await runs.submit._handler(ctx, { ...claim, inputs, claimedFrames: 100 })
  assert.equal(queued.length, 0)
  const calls = ctx.scheduler.runAfter.mock.calls
  assert.equal(calls.length, 2)
  const args = calls[1].arguments[2]
  assert.deepEqual(args, { player, deaths: 2, nonce })
  await commission.dispatch._handler(ctx, args)
  await commission.dispatch._handler(ctx, args)
  assert.equal(tables.commissions.length, 1)
})

test('a fallback keeps the summon control locked until late publication or expiry', async (t) => {
  const { ctx, db, player } = await fixture(t)
  const id = db.insert('commissions', { player, status: 'library', deadline: Date.now() - 10 })
  assert.equal((await commission.view._handler(ctx, { token })).awaitingLate, true)
  db.patch('commissions', id, { finished: Date.now() })
  assert.equal((await commission.view._handler(ctx, { token })).awaitingLate, false)
})

function enableCommissions() {
  Object.assign(process.env, {
    QED_CPU_CAP: '54000',
    QED_TOKEN_CAP: '550000',
    DAYTONA_API_KEY: 'fixture',
    QED_OWNER: 'fixture',
  })
}

test('first verified death unlocks summon and global denial spends no player token', async (t) => {
  const { ctx, tables, db, player, queued } = await fixture(t)
  const scheduled = t.mock.method(ctx.scheduler, 'runAt')
  const now = Date.UTC(2026, 11, 20, 12)
  t.mock.timers.enable({ apis: ['Date'], now })
  enableCommissions()
  db.patch('players', player, { deaths: 0 })
  await assert.rejects(commission.summon._handler(ctx, { token, nonce }), /One verified/)
  db.patch('players', player, { deaths: 1 })
  limits.check.mock.mockImplementation(async (_, name) =>
    name === 'global' ? { ok: false, retryAfter: 5123.5 } : { ok: true },
  )
  assert.deepEqual(await commission.summon._handler(ctx, { token, nonce }), {
    id: null,
    retryAfterMs: 5124,
    retryAt: now + 5124,
  })
  assert.equal(limits.limit.mock.callCount(), 0)
  assert.equal(tables.commissions.length, 0)
  assert.equal(tables.owners.length, 0)
  assert.equal(queued.length, 0)
  assert.equal(scheduled.mock.callCount(), 0)
  limits.check.mock.mockImplementation(async () => ({ ok: true }))
  assert((await commission.summon._handler(ctx, { token, nonce })).id)
  assert.equal(tables.commissions.length, 1)
  assert.equal(queued.length, 1)
  assert.equal(scheduled.mock.callCount(), 2)
})

test('twelve distinct commissions fit a session, then one refills in five minutes across the hour', async (t) => {
  const { ctx, db, tables, queued } = await fixture(t)
  const now = Date.UTC(2026, 11, 20, 12, 58)
  t.mock.timers.enable({ apis: ['Date'], now })
  enableCommissions()
  const scheduled = t.mock.method(ctx.scheduler, 'runAt')
  // Use the component's actual refill and retry math against in-memory balances.
  const balances = new Map()
  function charge(write) {
    return async (_, name, { key }) => {
      const k = name + ':' + key
      const next = calculateRateLimit(balances.get(k) ?? null, limits.limits[name], Date.now(), 1)
      if (next.retryAfter !== undefined) return { ok: false, retryAfter: next.retryAfter }
      if (write) balances.set(k, next)
      return { ok: true }
    }
  }
  limits.check.mock.mockImplementation(charge(false))
  limits.limit.mock.mockImplementation(charge(true))
  const summon = (i) =>
    commission.summon._handler(ctx, { token, nonce: i.toString(16).padStart(32, '0') })
  for (let i = 1; i <= 12; i++) {
    const { id } = await summon(i)
    assert(id)
    assert.deepEqual(await summon(i), { id })
    assert.deepEqual(await summon(i + 100), { id })
    db.patch('commissions', id, { finished: Date.now(), status: 'ready' })
    db.patch('owners', db.get('commissions', id).owner, { done: true })
  }
  assert.deepEqual(await summon(13), { id: null, retryAfterMs: 300000, retryAt: now + 300000 })
  t.mock.timers.tick(299999)
  assert.deepEqual(await summon(13), { id: null, retryAfterMs: 1000, retryAt: Date.now() + 1000 })
  assert.equal(tables.commissions.length, 12)
  assert.equal(tables.owners.length, 12)
  assert.equal(tables.budget[0].commissions, 12)
  assert.equal(queued.length, 12)
  assert.equal(scheduled.mock.callCount(), 24)
  assert.equal(limits.limit.mock.callCount(), 24)
  t.mock.timers.tick(1)
  assert((await summon(13)).id)
  assert.equal(tables.commissions.length, 13)
})

test('the 600th admission fills the UTC ledger, including library selections, and the later reset wins', async (t) => {
  const { ctx, db, tables, queued } = await fixture(t)
  const midnight = Date.UTC(2026, 11, 21)
  t.mock.timers.enable({ apis: ['Date'], now: midnight - 120000 })
  enableCommissions()
  const scheduled = t.mock.method(ctx.scheduler, 'runAt')
  const budget = await sandboxes.ledger(ctx, sandboxes.dayOf(Date.now()))
  db.patch('budget', budget._id, { commissions: 599, tokensUsed: 550000 })
  const { id } = await commission.summon._handler(ctx, { token, nonce })
  assert(id)
  assert.equal(tables.budget[0].commissions, 600)
  db.patch('commissions', id, { finished: Date.now(), status: 'library' })
  const retry = () => commission.summon._handler(ctx, { token, nonce: '2'.repeat(32) })
  assert.deepEqual(await retry(), { id: null, retryAfterMs: 120000, retryAt: midnight })
  limits.check.mock.mockImplementation(async (_, name) =>
    name === 'commission' ? { ok: false, retryAfter: 180000 } : { ok: true },
  )
  assert.deepEqual(await retry(), { id: null, retryAfterMs: 180000, retryAt: midnight + 60000 })
  assert.equal(tables.owners.length, 0)
  assert.equal(tables.commissions.length, 1)
  assert.equal(limits.limit.mock.callCount(), 2)
  assert.equal(scheduled.mock.callCount(), 2)
  assert.equal(queued.length, 0)
  t.mock.timers.tick(120000)
  limits.check.mock.mockImplementation(async () => ({ ok: true }))
  assert((await retry()).id)
  assert.equal(tables.budget[1].commissions, 1)
})

test('the global commission window starts at UTC midnight and submissions recharge every 2.5 seconds', () => {
  assert.deepEqual(limits.limits.global, { kind: 'fixed window', rate: 600, period: 86400000, start: 0 })
  assert.deepEqual(limits.limits.submit, { kind: 'token bucket', rate: 24, period: 60000, capacity: 12 })
})

test('a seventh commission gets a vector match now and a fresh proof window after dispatch', async (t) => {
  const { ctx, db, player, attack, queued } = await fixture(t)
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 20) })
  Object.assign(process.env, {
    QED_CPU_CAP: '54000',
    QED_TOKEN_CAP: '550000',
    DAYTONA_API_KEY: 'fixture',
    QED_OWNER: 'fixture',
  })
  const scheduled = t.mock.method(ctx.scheduler, 'runAt')
  for (let i = 0; i < 6; i++) db.insert('owners', { commission: 'other' + i })
  assert.equal(await commission.reserve(ctx, db.get('players', player), true), null)
  const { id } = await commission.request(ctx, db.get('players', player), nonce)
  const read = () => db.get('commissions', id)
  assert.equal(queued.length, 1)
  assert.equal(read().reason, 'busy')
  assert.equal(scheduled.mock.calls[0].arguments[0], Date.now())
  await commission.select._handler(ctx, { commission: id, ids: [attack], searched: true })
  assert.equal(read().fromVector, true)
  assert.equal(read().finished, undefined)
  assert.equal(db.get('players', player).next, attack)
  t.mock.timers.tick(44000)
  const owner = read().owner
  await commission.dispatchQueued._handler(ctx, { owner })
  const deadline = Date.now() + 20000
  assert.equal(read().deadline, deadline)
  t.mock.timers.tick(1000)
  await commission.dispatchQueued._handler(ctx, { owner })
  assert.equal(read().deadline, deadline)
  assert.equal((await commission.job._handler(ctx, { owner })).c.selected, attack)
  t.mock.timers.tick(24000)
  await commission.expire._handler(ctx, { commission: id })
  assert.equal(read().status, 'library')
  assert.equal(await commission.job._handler(ctx, { owner }), null)
})

test('a draft may stream before binding but may not settle on an absent or stale lease', async (t) => {
  const { ctx, db, player } = await fixture(t)
  const owner = db.insert('owners', { player })
  const id = db.insert('commissions', {
    owner,
    player,
    draftCount: 1,
    version: 'QED1',
    deadline: Date.now() + 20000,
  })
  db.patch('owners', owner, { commission: id })
  const draft = db.insert('drafts', {
    commission: id,
    ordinal: 1,
    nextChunk: 0,
    streamId: 'one',
    code: '',
    status: 'writing',
  })
  ctx.runMutation = t.mock.fn()
  await commission.chunk._handler(ctx, {
    commission: id,
    draft,
    streamId: 'one',
    index: 0,
    text: '// Start',
    final: true,
  })
  assert.equal(db.get('drafts', draft).status, 'proving')
  assert.equal(ctx.runMutation.mock.callCount(), 1)
  const reject = () =>
    commission.reject._handler(ctx, { commission: id, draft, failure: { reason: 'idle' } })
  await assert.rejects(reject(), /Lost lease/)
  const lease = db.insert('sandboxes', { state: 'leased', generation: 2, job: 'architect-' + owner })
  await assert.rejects(
    commission.bind._handler(ctx, { owner, slot: lease, generation: 1 }),
    /Lease mismatch/,
  )
  await commission.bind._handler(ctx, { owner, slot: lease, generation: 2 })
  await reject()
  assert.equal(db.get('drafts', draft).status, 'rejected')
})

test('every repeated family gets an exact unused recipe with no second spiral', () => {
  for (const [family, repeated] of Object.entries({
    rose: 'fan+petal+ring',
    curtain: 'cross+curtain+rain',
    fan: 'fan+rain+ring',
    lattice: 'cross+cross+ring',
    orbital: 'fan+orbit+ring',
    vortex: 'rain+ring+spiral',
  })) {
    for (let i = 0; i < 32; i++) {
      const { message, required, available } = brief(family, profiles[i % 3].profile, [repeated], i)
      assert(available.includes(required))
      assert.notEqual(required.split('+').sort().join('+'), repeated)
      assert.equal(message.split('Required call list in order: ' + required + '.').length, 3)
      assert(required.split('+').filter((x) => x === 'spiral').length <= 1)
    }
  }
})

test('a queued prover waits without a CPU charge when five are leased and one is quarantined', async (t) => {
  const { db, ctx, tables } = await fixture(t)
  Object.assign(process.env, { QED_CPU_CAP: '54000', DAYTONA_API_KEY: 'fixture', QED_OWNER: 'fixture' })
  const now = Date.now()
  const ids = Object.entries(sizes).map(([slot, cpu]) =>
    db.insert('sandboxes', {
      slot,
      cpu,
      generation: 1,
      ...(slot.startsWith('prove')
        ? {
            state: slot === 'prove5' ? 'quarantined' : 'leased',
            name: slot,
            expires: now + 60000,
            job: 'existing-' + slot,
          }
        : { state: 'free' }),
    }),
  )
  const reserve = () =>
    sandboxes.reserve._handler(ctx, { slot: 'prove', job: 'new', seen: now, inventory: [] })
  assert.equal(await reserve(), null)
  assert.equal(tables.budget.length, 0)
  db.patch('sandboxes', ids[2], { state: 'free', job: undefined, name: undefined })
  const lease = await reserve()
  assert.equal(lease.id, ids[2])
  assert.equal(lease.generation, 2)
  assert.equal(tables.budget[0].cpuReserved, 300)
  assert.equal(tables.budget[0].peak, 6)
})
