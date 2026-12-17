import { v } from 'convex/values'
import { vOnCompleteArgs } from '@convex-dev/workpool'
import type { StreamId } from '@convex-dev/persistent-text-streaming'
import { cosine, matchVector, type Family } from '@qed/engine'
import { components, internal } from './_generated/api'
import type { Id, Doc } from './_generated/dataModel'
import { internalMutation, query, env, type MutationCtx } from './_generated/server'
import { limits, proverPool, streams } from './components'
import { dayOf, ledger } from './sandboxes'
import { session } from './players'

const identity = { commission: v.id('commissions'), version: v.string() }
type Commission = Doc<'commissions'>
async function best(ctx: MutationCtx, c: Commission, ids: Id<'attacks'>[]) {
  const p = (await ctx.db.get('players', c.player))!
  const recent = new Set(
    await Promise.all(p.recent.map(async (id) => (await ctx.db.get('attacks', id))?.motif)),
  )
  const options: Doc<'attacks'>[] = []
  for (const id of ids.slice(0, 24)) {
    const a = await ctx.db.get('attacks', id)
    if (a?.version === c.version && a.status === 'legendary' && !recent.has(a.motif)) options.push(a)
  }
  if (!options.length) {
    const seeds = await ctx.db.query('attacks').withIndex('by_number').take(12)
    options.push(
      ...seeds.filter(
        (a) =>
          a.author === 'seed' &&
          a.version === c.version &&
          a.status !== 'retired' &&
          !recent.has(a.motif),
      ),
    )
  }
  const profile = matchVector(c.profile)
  return options.sort(
    (a, b) => cosine(profile, b.matchVec) - cosine(profile, a.matchVec) || a.number - b.number,
  )[0]
}
async function choose(ctx: MutationCtx, c: Commission, a: Doc<'attacks'> | undefined) {
  if (c.selected || c.version !== 'QED1') return
  await ctx.db.patch('commissions', c._id, { selected: a?._id, status: a ? 'library' : 'failed' })
  const latest = await ctx.db
    .query('commissions')
    .withIndex('by_player', (q) => q.eq('player', c.player))
    .order('desc')
    .first()
  if (a && latest?._id === c._id) await ctx.db.patch('players', c.player, { next: a._id })
}
// M3 streams and independently re-certifies an existing score. No model or token spend.
export async function dispatch(ctx: MutationCtx, player: Id<'players'>, nonce: string, family: Family) {
  const p = (await ctx.db.get('players', player))!
  if (p.deaths % 2 !== 0) return
  const now = Date.now(),
    version = 'QED1',
    deadline = now + 20000
  const budget = await ledger(ctx, dayOf(now))
  const allowed =
    Number(env.QED_CPU_CAP) >= budget.cpuReserved + budget.cpuSeconds + 600 &&
    budget.commissions < 150 &&
    (await limits.limit(ctx, 'commission', { key: player })).ok &&
    (await limits.limit(ctx, 'global')).ok
  const commission = await ctx.db.insert('commissions', {
    player,
    nonce,
    family,
    version,
    profile: p.fingerprint,
    deadline,
    draftCount: 0,
    status: 'queued',
  })
  if (!allowed) {
    const c = (await ctx.db.get('commissions', commission))!
    return await choose(ctx, c, await best(ctx, c, []))
  }
  await ctx.db.patch('budget', budget._id, { commissions: budget.commissions + 1 })
  const workId = await proverPool.enqueueAction(
    ctx,
    internal.daytona.recertify,
    { commission, version, profile: p.fingerprint },
    { retry: false, onComplete: internal.commission.complete, context: { commission, version } },
  )
  await ctx.db.patch('commissions', commission, { workId })
  await ctx.scheduler.runAt(deadline, internal.commission.fallbackIfLate, { commission, version })
}
export const prepare = internalMutation({
  args: { ...identity, ids: v.array(v.id('attacks')) },
  handler: async (ctx, { commission, version, ids }) => {
    const c = await ctx.db.get('commissions', commission)
    if (c?.status !== 'queued' || c.version !== version || Date.now() >= c.deadline) return null
    const a = await best(ctx, c, ids)
    if (!a) return null
    const streamId = await streams.createStream(ctx)
    const draft = await ctx.db.insert('drafts', {
      commission,
      ordinal: 1,
      streamId,
      code: '',
      nextChunk: 0,
      status: 'writing',
    })
    await ctx.db.patch('commissions', commission, { draftCount: 1, status: 'writing' })
    return { attack: a._id, code: a.code, hash: a.proofHash, draft, streamId }
  },
})
export const chunk = internalMutation({
  args: {
    ...identity,
    draft: v.id('drafts'),
    streamId: v.string(),
    index: v.number(),
    text: v.string(),
    final: v.boolean(),
  },
  handler: async (ctx, { commission, version, draft, streamId, index, text, final }) => {
    const c = await ctx.db.get('commissions', commission),
      d = await ctx.db.get('drafts', draft)
    if (
      c?.version !== version ||
      c.status !== 'writing' ||
      Date.now() >= c.deadline ||
      d?.commission !== commission ||
      d.streamId !== streamId ||
      d.nextChunk !== index ||
      d.status !== 'writing'
    )
      throw Error('Stale stream')
    const code = d.code + text
    if (new TextEncoder().encode(code).length > 8192) throw Error('Oversized score')
    await ctx.runMutation(components.persistentTextStreaming.lib.addChunk, { streamId, text, final })
    await ctx.db.patch('drafts', draft, {
      code,
      nextChunk: index + 1,
      status: final ? 'proving' : 'writing',
    })
    if (final) await ctx.db.patch('commissions', commission, { status: 'proving' })
  },
})
export const bind = internalMutation({
  args: { ...identity, slot: v.id('sandboxes'), generation: v.number() },
  handler: async (ctx, { commission, slot, version, generation }) => {
    const c = await ctx.db.get('commissions', commission),
      s = await ctx.db.get('sandboxes', slot)
    if (
      c?.status !== 'proving' ||
      c.version !== version ||
      c.lease ||
      s?.state !== 'leased' ||
      s.generation !== generation ||
      s.job !== 'library-' + commission ||
      Date.now() >= c.deadline
    )
      throw Error('Lease mismatch')
    await ctx.db.patch('commissions', commission, { lease: slot })
  },
})
async function finish(
  ctx: MutationCtx,
  c: Commission,
  result?: { attack: Id<'attacks'>; hash: string },
) {
  if (c.selected || c.status === 'failed') return
  const d = await ctx.db
    .query('drafts')
    .withIndex('by_commission', (q) => q.eq('commission', c._id))
    .first()
  const a = result ? await ctx.db.get('attacks', result.attack) : null
  const expired = Date.now() >= c.deadline
  const valid =
    !expired &&
    a &&
    a.version === c.version &&
    a.status !== 'retired' &&
    a.proofHash === result?.hash &&
    d?.status === 'proving' &&
    a.code === JSON.stringify(JSON.parse(d.code))
  if (d) {
    if (d.status === 'writing')
      await ctx.runMutation(components.persistentTextStreaming.lib.setStreamStatus, {
        streamId: d.streamId,
        status: expired ? 'timeout' : 'error',
      })
    await ctx.db.patch(
      'drafts',
      d._id,
      valid
        ? { status: 'proven', proofHash: a.proofHash, counts: a.counts }
        : {
            status: 'error',
            failure: { reason: expired ? 'timeout' : 'replay', detail: 'Library fallback' },
          },
    )
  }
  await choose(ctx, c, valid ? a : await best(ctx, c, []))
}
export const complete = internalMutation({
  args: vOnCompleteArgs(v.object(identity)),
  handler: async (ctx, { context: { commission, version }, result, workId }) => {
    const c = await ctx.db.get('commissions', commission)
    if (c?.version === version && c.workId === workId)
      await finish(ctx, c, result.kind === 'success' ? result.returnValue : undefined)
  },
})
export const fallbackIfLate = internalMutation({
  args: identity,
  handler: async (ctx, { commission, version }) => {
    const c = await ctx.db.get('commissions', commission)
    if (c?.version === version && Date.now() >= c.deadline) await finish(ctx, c)
  },
})
export const view = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const { player } = await session(ctx, token)
    if (!player) return null
    const c = await ctx.db
      .query('commissions')
      .withIndex('by_player', (q) => q.eq('player', player._id))
      .order('desc')
      .first()
    if (!c) return null
    const d = await ctx.db
      .query('drafts')
      .withIndex('by_commission', (q) => q.eq('commission', c._id))
      .first()
    const body = d ? await streams.getStreamBody(ctx, d.streamId as StreamId) : null
    return {
      status: c.status,
      source: body?.text ?? '',
      stream: body?.status,
      draft: d?.status,
      selected: c.selected ? (await ctx.db.get('attacks', c.selected))?.number : undefined,
    }
  },
})
