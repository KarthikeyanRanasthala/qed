import { v } from 'convex/values'
import { vOnCompleteArgs } from '@convex-dev/workpool'
import { compile, reconstruct, decodeInputs, FRAMES, MAX_LOG } from '@qed/engine'
import {
  mutation,
  internalMutation,
  query,
  internalQuery,
  env,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import type { Id } from './_generated/dataModel'
import { internal } from './_generated/api'
import { sha, checkVector, requirePlayer, record } from './players'
import { scoreOf } from './commission'
import { limits, ranks, verifyPool } from './components'

const owner = { token: v.string(), nonce: v.string() }
async function find(ctx: QueryCtx, player: Id<'players'>, nonce: string) {
  return await ctx.db
    .query('runs')
    .withIndex('by_nonce', (q) => q.eq('player', player).eq('nonce', nonce))
    .unique()
}
async function admitSubmission(ctx: MutationCtx, player: Id<'players'>, clear: boolean) {
  await limits.limit(ctx, 'submit', { key: player, throws: true })
  await limits.limit(ctx, clear ? 'submitRun' : 'submitDeath', { throws: true })
}

// Only transport/worker failures reach this backoff. A completed verification
// returning null or a contradictory result is a terminal invalid replay.
const backoff = [5000, 30000, 120000, 360000]
async function enqueue(ctx: MutationCtx, run: Id<'runs'>, retries = 0, runAfter = 0) {
  const workId = await verifyPool.enqueueAction(
    ctx,
    internal.daytona.verify,
    { run },
    {
      retry: false,
      runAfter,
      onComplete: internal.runs.settle,
      context: { run },
    },
  )
  await ctx.db.patch('runs', run, { workId, retries })
}
export const submit = mutation({
  args: {
    ...owner,
    number: v.number(),
    version: v.string(),
    proofHash: v.string(),
    claimedFrames: v.number(),
    claimedClear: v.boolean(),
    inputs: v.bytes(),
  },
  handler: async (ctx, { token, number, inputs, ...claim }): Promise<Id<'runs'>> => {
    if (
      inputs.byteLength === 0 ||
      inputs.byteLength > MAX_LOG ||
      !Number.isInteger(claim.claimedFrames) ||
      claim.claimedFrames < 1 ||
      claim.claimedFrames > FRAMES ||
      !/^[0-9a-f]{32}$/.test(claim.nonce)
    )
      throw Error('Invalid submission')
    const p = await requirePlayer(ctx, token)
    const a = await ctx.db
      .query('attacks')
      .withIndex('by_number', (q) => q.eq('number', number))
      .unique()
    if (
      !a ||
      a.status === 'retired' ||
      a.status === 'review' ||
      a.version !== 'QED1' ||
      a.version !== claim.version ||
      a.proofHash !== claim.proofHash
    )
      throw Error('Unknown proof')
    const inputsHash = await sha(inputs)
    const previous = await find(ctx, p._id, claim.nonce)
    if (previous) {
      if (
        previous.inputsHash !== inputsHash ||
        previous.attack !== a._id ||
        previous.claimedClear !== claim.claimedClear ||
        previous.claimedFrames !== claim.claimedFrames
      )
        throw Error('Nonce conflict')
      return previous._id
    }
    const moves = decodeInputs(inputs, claim.nonce, a.proofHash)
    if (
      claim.claimedClear !== (claim.claimedFrames === FRAMES) ||
      moves.length !== claim.claimedFrames - Number(claim.claimedClear)
    )
      throw Error('Invalid replay duration')
    await admitSubmission(ctx, p._id, claim.claimedClear)
    // The immutable, server-certified score compiles to the exact stored timeline.
    // Reject early exits, extra input and clear-as-death claims before any writes.
    const death = claim.claimedClear ? null : reconstruct(compile(scoreOf(a)), moves)
    if (death && (death.cleared || death.survivedFrames !== claim.claimedFrames))
      throw Error('Invalid death tick')
    if (death) checkVector(death.fingerprint)
    const file = death
      ? inputs
      : await ctx.storage.store(new Blob([inputs], { type: 'application/octet-stream' }))
    const run = await ctx.db.insert('runs', {
      player: p._id,
      attack: a._id,
      inputs: file,
      inputsHash,
      ...claim,
      ...(death
        ? {
            verified: 'ok' as const,
            verifiedAt: Date.now(),
            survivedFrames: death.survivedFrames,
            cleared: false,
            fingerprint: death.fingerprint,
          }
        : { verified: 'pending' as const }),
    })
    if (death) {
      await record(ctx, (await ctx.db.get('runs', run))!, death.fingerprint)
      // Ranking is a shared write per attack. Schedule it transactionally so
      // simultaneous deaths don't replay physics on aggregate write conflicts.
      await ctx.scheduler.runAfter(0, internal.runs.rankDeath, { run })
      const deaths = p.deaths + 1
      if (deaths === 1 || deaths % 2 === 0)
        await ctx.scheduler.runAfter(0, internal.commission.dispatch, {
          player: p._id,
          deaths,
          nonce: claim.nonce,
        })
    } else await enqueue(ctx, run)
    return run
  },
})
export const rankDeath = internalMutation({
  args: { run: v.id('runs') },
  handler: async (ctx, { run }) => {
    const r = await ctx.db.get('runs', run)
    if (r?.verified === 'ok' && r.cleared === false) await ranks.insertIfDoesNotExist(ctx, r)
  },
})
// A long outage leaves an owner-retryable receipt, never a forged score.
export const retry = mutation({
  args: owner,
  handler: async (ctx, { token, nonce }): Promise<void> => {
    const p = await requirePlayer(ctx, token)
    const r = await find(ctx, p._id, nonce)
    if (!r || r.verified !== 'pending' || r.workId) return
    if (!r.claimedClear) return
    await admitSubmission(ctx, p._id, true)
    await enqueue(ctx, r._id)
  },
})
export const job = internalQuery({
  args: { run: v.id('runs') },
  handler: async (ctx, { run }) => {
    const r = await ctx.db.get('runs', run)
    if (!r || !r.claimedClear || typeof r.inputs !== 'string' || r.verified !== 'pending') return null
    const a = await ctx.db.get('attacks', r.attack)
    if (
      !a ||
      a.version !== r.version ||
      a.proofHash !== r.proofHash ||
      a.status === 'retired' ||
      a.status === 'review'
    )
      return null
    const { inputs, nonce, inputsHash, claimedFrames, claimedClear } = r
    return {
      timeline: a.timeline,
      inputs,
      meta: {
        version: a.version,
        proofHash: a.proofHash,
        nonce,
        inputsHash,
        claimedFrames,
        claimedClear,
      },
    }
  },
})
export const settle = internalMutation({
  args: vOnCompleteArgs(v.object({ run: v.id('runs') })),
  handler: async (ctx, { workId, context: { run }, result }) => {
    const r = await ctx.db.get('runs', run)
    if (!r || r.verified !== 'pending' || r.workId !== workId) return
    const verifiedAt = Date.now()
    const a = await ctx.db.get('attacks', r.attack)
    const bound =
      a &&
      a.status !== 'retired' &&
      a.status !== 'review' &&
      a.proofHash === r.proofHash &&
      a.version === r.version
    if (bound && result.kind !== 'success') {
      const retries = r.retries ?? 0
      if (retries >= backoff.length || result.kind === 'canceled') {
        await ctx.db.patch('runs', run, { workId: undefined })
        return
      }
      const day = new Date(verifiedAt).toISOString().slice(0, 10)
      const budget = await ctx.db
        .query('budget')
        .withIndex('by_day', (q) => q.eq('day', day))
        .unique()
      // Used time cannot be reclaimed until midnight. Other outstanding reservations can drain sooner.
      const spent = budget && budget.cpuSeconds + 300 > Number(env.QED_CPU_CAP)
      const delay = spent
        ? Math.max(backoff[retries], 86400000 - (verifiedAt % 86400000))
        : backoff[retries]
      await enqueue(ctx, run, retries + 1, delay)
      return
    }
    const value = result.kind === 'success' ? result.returnValue : null
    if (
      !bound ||
      !value ||
      value.cleared !== r.claimedClear ||
      value.survivedFrames !== r.claimedFrames ||
      value.cleared !== (value.survivedFrames === FRAMES) ||
      !Array.isArray(value.fingerprint) ||
      value.fingerprint.length !== 24 ||
      value.fingerprint.some((x: number) => !Number.isFinite(x) || x < 0 || x > 1)
    ) {
      await ctx.db.patch('runs', run, {
        verified: 'failed',
        verifiedAt,
        failure: 'invalid replay',
      })
      return
    }
    const { survivedFrames, cleared, fingerprint } = value
    checkVector(fingerprint)
    const fields = { verified: 'ok' as const, verifiedAt, survivedFrames, cleared, fingerprint }
    await ctx.db.patch('runs', run, fields)
    const accepted = { ...r, ...fields }
    if (cleared) {
      // This index range read participates in the same serializable write as the outcome.
      const first = await ctx.db
        .query('firstClears')
        .withIndex('by_attack', (q) => q.eq('attack', r.attack))
        .unique()
      if (!first)
        await ctx.db.insert('firstClears', { attack: r.attack, player: r.player, run, at: verifiedAt })
    }
    await ranks.insert(ctx, accepted)
    await record(ctx, accepted, fingerprint)
  },
})
export const status = query({
  args: owner,
  handler: async (ctx, { token, nonce }) => {
    const p = await requirePlayer(ctx, token)
    const r = await find(ctx, p._id, nonce)
    return r
      ? {
          verified: r.verified,
          canRetry: r.verified === 'pending' && !r.workId,
          cleared: r.cleared,
          survivedFrames: r.survivedFrames,
          shareId: r.shareId,
          failure: r.failure,
        }
      : null
  },
})
export const share = mutation({
  args: { ...owner, enabled: v.boolean() },
  handler: async (ctx, { token, nonce, enabled }) => {
    const p = await requirePlayer(ctx, token)
    const r = await find(ctx, p._id, nonce)
    if (r?.verified !== 'ok') throw Error('Verified replay required')
    if (!enabled) {
      await ctx.db.patch('runs', r._id, { shareId: undefined, sharedLog: undefined })
      return null
    }
    if (r.shareId) return r.shareId
    const sharedLog =
      typeof r.inputs === 'string' ? await (await ctx.storage.get(r.inputs))?.arrayBuffer() : r.inputs
    if (!sharedLog) throw Error('Missing replay')
    if ((await sha(sharedLog)) !== r.inputsHash) throw Error('Replay changed')
    // The public query never returns a permanent URL into private storage.
    const shareId = crypto.randomUUID().replaceAll('-', '')
    await ctx.db.patch('runs', r._id, { shareId, sharedLog })
    return shareId
  },
})

// A receipt for internal reconciliation and redelivery. It contains no session or raw log.
export const receipt = internalQuery({
  args: { run: v.id('runs') },
  handler: async (ctx, { run }) => {
    const r = await ctx.db.get('runs', run)
    if (!r?.workId || r.verified !== 'ok') return null
    return {
      workId: r.workId,
      context: { run },
      result: {
        kind: 'success' as const,
        returnValue: {
          survivedFrames: r.survivedFrames,
          cleared: r.cleared,
          fingerprint: r.fingerprint,
        },
      },
    }
  },
})

// Owners can revoke a link after reloading the game or starting another run.
export const links = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const p = await requirePlayer(ctx, token)
    const rows = await ctx.db
      .query('runs')
      .withIndex('by_player_share', (q) => q.eq('player', p._id).gt('shareId', ''))
      .take(24)
    return await Promise.all(
      rows.map(async (r) => ({
        nonce: r.nonce,
        shareId: r.shareId!,
        title: (await ctx.db.get('attacks', r.attack))!.title,
        frames: r.survivedFrames!,
      })),
    )
  },
})
