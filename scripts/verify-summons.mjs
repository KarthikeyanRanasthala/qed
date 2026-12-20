// Run against a seeded anonymous backend, with QED_DRILLS=1 for read-only timing data.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { api } from '../convex/_generated/api.js'
import { proverCount, slots } from '../convex/capacity.ts'
import { client, player, random, status, submission, waitFor } from './replay-case.mjs'
import { admin } from './local-env.mjs'
const ledger = () => admin('sandboxes:status', { day: new Date().toISOString().slice(0, 10) })
const count = 17
const free = () => ledger().slots.every((s) => s.state === 'free')
assert(free() && admin('daytona:audit').count === 0)
assert.deepEqual(admin('trials:results', { ids: [] }), [])
const report = { utc: new Date().toISOString(), count, proverCount }
try {
  const players = await Promise.all(Array.from({ length: count }, () => player()))
  const claims = await Promise.all(players.map((p) => submission(p.token, 1, true)))
  await Promise.all(
    claims.map(async (claim) => {
      await client.mutation(api.runs.submit, claim, { skipQueue: true })
      assert.equal((await status(claim)).verified, 'ok')
    }),
  )
  const t0 = performance.now()
  // Start all requests together. An OCC retry always reuses the same idempotency nonce.
  const sent = await Promise.all(
    players.map(async ({ token }) => {
      const args = { token, nonce: random() }
      for (let retry = 0; ; retry++) {
        try {
          const { id } = await client.mutation(api.commission.summon, args, { skipQueue: true })
          assert(id, 'Summon quota denied')
          return { id, ackMs: Math.round(performance.now() - t0), retry }
        } catch (e) {
          if (retry === 4 || !/optimistic|concurrent|changed while/i.test(e.message)) throw e
          await delay(50 * 2 ** retry)
        }
      }
    }),
  )
  const ids = sent.map((s) => s.id)
  assert.equal(new Set(ids).size, count)
  const initial = await Promise.all(
    players.map(
      async ({ token }) =>
        await waitFor(async () => {
          const view = await client.query(api.commission.view, { token })
          return (
            view?.attack && {
              status: view.status,
              reason: view.reason,
              elapsed: Math.round(performance.now() - t0),
            }
          )
        }),
    ),
  )
  const results = await waitFor(() => {
    const rows = admin('trials:results', { ids })
    return rows.length === count && rows.every((r) => r.done) && rows
  })
  report.rows = results.map((r, i) => ({
    ackMs: sent[i].ackMs,
    retries: sent[i].retry,
    playableMs: initial[i].elapsed,
    first: initial[i].status,
    status: r.status,
    reason: r.reason,
    queuedMs: r.queuedMs,
    fallbackMs: r.fallbackMs,
    fromVector: r.fromVector,
    searched: r.searched,
    firstChunkMs: r.firstChunkMs,
    readyMs: r.readyMs,
    proofMs: r.ms,
    attempts: r.attempts.length,
    late: r.late,
    nextMatchesLate: r.nextMatchesLate,
  }))
  const queued = report.rows.filter((r) => r.reason === 'busy')
  const overlaps = report.rows.filter(
    (r) => r.readyMs != null && r.firstChunkMs != null && r.firstChunkMs < r.readyMs,
  )
  Object.assign(report, {
    queued: queued.length,
    longestBusyWaitMs: Math.max(...queued.map((r) => r.playableMs)),
    overlappingStreams: overlaps.length,
    personal: results.filter((r) => r.attack).length,
    preserved: queued.filter((r) => r.nextMatchesLate).length,
  })
  assert.equal(queued.length, count - proverCount)
  assert(queued.every((r) => r.first === 'library' && r.fromVector && r.searched && r.fallbackMs < 5000))
  assert(queued.every((r) => r.queuedMs != null))
  assert(queued.every((r) => r.proofMs === null || (r.late && r.nextMatchesLate)))
  assert(report.preserved > 0 && overlaps.length > 0)
} finally {
  // Preserve the observations even if an ambiguous provider response
  // leaves one slot awaiting the six-minute reconciliation window.
  const file = 'artifacts/summon_burst.json'
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
  const end = Date.now() + 430000
  while (!free() && Date.now() < end) await delay(3000)
  const { count: remaining, cpu, running, states } = admin('daytona:audit')
  const { budget, slots: pool } = ledger()
  report.final = {
    utc: new Date().toISOString(),
    remaining,
    cpu,
    running,
    states,
    peak: budget.peak,
    free: pool.filter((s) => s.state === 'free').length,
  }
  const { rows, ...summary } = report
  console.log(summary)
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
  assert.equal(remaining, 0)
  assert.equal(report.final.free, slots.length)
  assert(budget.peak <= 9 && budget.peak >= proverCount)
}
