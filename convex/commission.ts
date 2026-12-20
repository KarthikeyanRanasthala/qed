import { v } from 'convex/values'
import { DAY } from '@convex-dev/rate-limiter'
import { vOnCompleteArgs } from '@convex-dev/workpool'
import type { StreamId } from '@convex-dev/persistent-text-streaming'
import { cosine, matchVector, compile, motif, type Score } from '@qed/engine'
import { components, internal } from './_generated/api'
import {
  internalMutation,
  internalQuery,
  internalAction,
  mutation,
  query,
  env,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server'
import type { Id, Doc } from './_generated/dataModel'
import { dailyCommissionLimit, limits, proverPool, streams } from './components'
import { failure, proof, vector } from './schema'
import { checkVector, requirePlayer, session, sha } from './players'
import { ledger, dayOf } from './sandboxes'
import { proverCount, sizes } from './capacity'
import { draw } from './mastra/bag'

const cid = v.id('commissions'),
  oid = v.id('owners')
const reservation = 15000
type Player = Doc<'players'>
type SummonResult = { id: Id<'commissions'> } | { id: null; retryAfterMs: number; retryAt: number }

// The component stores remaining balances by name and key. Don't carry a
// depleted fixed window into a new bucket. The day's ledger survives rollout.
const playerLimit = (id: Id<'players'>) => ({ key: 'bucket:' + id })
const globalLimit = { key: 'daily-' + dailyCommissionLimit }
type Attack = Doc<'attacks'>
export const scoreOf = (a: Attack): Score => JSON.parse(a.scoreJson ?? a.code)
const latest = (ctx: QueryCtx, player: Id<'players'>) =>
  ctx.db
    .query('commissions')
    .withIndex('by_player', (q) => q.eq('player', player))
    .order('desc')
    .first()
const drafts = (ctx: QueryCtx, commission: Id<'commissions'>) =>
  ctx.db
    .query('drafts')
    .withIndex('by_commission', (q) => q.eq('commission', commission))
    .order('desc')
    .take(3)
// Count unfinished Workpool jobs, including workers still creating their sandbox.
const outstanding = (ctx: QueryCtx) =>
  ctx.db
    .query('owners')
    .withIndex('by_done', (q) => q.eq('done', undefined))
    .take(proverCount + 1)
export async function reserve(ctx: MutationCtx, p: Player, warm: boolean, interactive = true) {
  const now = Date.now(),
    day = dayOf(now),
    budget = await ledger(ctx, day)
  // This indexed range read and owner assignment share the request transaction.
  // A waiting sandbox has no player data. The first interactive request can
  // claim the existing worker and token reservation, even for another player.
  const idle = await ctx.db
    .query('owners')
    .withIndex('by_idle', (q) => q.eq('commission', undefined).eq('done', undefined).gt('expires', now))
    .first()
  if (idle) {
    if (warm) return idle.player === p._id ? idle._id : null
    if (interactive && idle.day === day) {
      if (idle.player !== p._id) {
        const prior = await ctx.db.get('players', idle.player)
        if (prior?.owner === idle._id) await ctx.db.patch('players', prior._id, { owner: undefined })
        await ctx.db.patch('owners', idle._id, { player: p._id })
        await ctx.db.patch('players', p._id, { owner: idle._id })
      }
      return idle._id
    }
  }
  if (
    budget.commissions >= dailyCommissionLimit ||
    !(Number(env.QED_TOKEN_CAP) >= budget.tokensReserved + budget.tokensUsed + reservation) ||
    !(Number(env.QED_CPU_CAP) >= budget.cpuReserved + budget.cpuSeconds + sizes.prove0 * 300) ||
    !env.DAYTONA_API_KEY ||
    !env.QED_OWNER
  )
    return null
  if (
    warm &&
    ((await outstanding(ctx)).length >= proverCount ||
      !(await limits.check(ctx, 'commission', playerLimit(p._id))).ok ||
      !(await limits.check(ctx, 'global', globalLimit)).ok)
  )
    return null
  const owner = await ctx.db.insert('owners', {
    player: p._id,
    day,
    reserved: reservation,
    expires: now + 25000,
  })
  await ctx.db.patch('budget', budget._id, { tokensReserved: budget.tokensReserved + reservation })
  await ctx.db.patch('players', p._id, { owner })
  const workId = await proverPool.enqueueAction(
    ctx,
    internal.mastra.architect.run,
    { owner },
    { retry: false, onComplete: internal.commission.complete, context: { owner } },
  )
  await ctx.db.patch('owners', owner, { workId })
  return owner
}
// Queue the trigger in the same transaction as the verified result. Workpool
// and budget contention must never force a physics replay to retry.
export const dispatch = internalMutation({
  args: { player: v.id('players'), deaths: v.number(), nonce: v.string() },
  handler: async (ctx, { player, deaths, nonce }) => {
    const p = await ctx.db.get('players', player)
    if (!p || p.deaths < deaths) return
    if (deaths === 1) {
      if (p.deaths === 1 && !p.owner && !(await latest(ctx, player))) await reserve(ctx, p, true)
    } else if (deaths > 0 && deaths % 2 === 0) await request(ctx, p, nonce)
  },
})
export async function request(
  ctx: MutationCtx,
  p: Player,
  nonce: string,
  test?: string,
  parents?: Id<'attacks'>[],
): Promise<SummonResult> {
  const known = await ctx.db
    .query('commissions')
    .withIndex('by_nonce', (q) => q.eq('player', p._id).eq('nonce', nonce))
    .unique()
  if (known) return { id: known._id }
  const prev = await latest(ctx, p._id)
  const now = Date.now()
  if (
    prev &&
    (!prev.finished || (!prev.selected && prev.reason === 'provider')) &&
    now < prev.deadline + 5000
  )
    return { id: prev._id }

  const budget = await ledger(ctx, dayOf(now))
  const personal = playerLimit(p._id)
  // Both checks and charges share this mutation's snapshot. Check without
  // spending so simultaneous denials can report the later reset time.
  const sessionLimit = await limits.check(ctx, 'commission', personal)
  const daily =
    budget.commissions >= dailyCommissionLimit
      ? { ok: false as const, retryAfter: DAY - (now % DAY) }
      : await limits.check(ctx, 'global', globalLimit)
  if (!sessionLimit.ok || !daily.ok) {
    const retryAfterMs = Math.max(
      1000,
      Math.ceil(sessionLimit.retryAfter ?? 0),
      Math.ceil(daily.retryAfter ?? 0),
    )
    return { id: null, retryAfterMs, retryAt: now + retryAfterMs }
  }
  // Fail closed on an unexpected rejection so Convex rolls both charges back.
  await limits.limit(ctx, 'global', { ...globalLimit, throws: true })
  await limits.limit(ctx, 'commission', { ...personal, throws: true })
  const recent = await Promise.all(p.recent.slice(-2).map((id) => ctx.db.get('attacks', id)))
  const { family, bag, assigned } = draw(
    p.bag ?? [],
    p.assigned ?? recent.flatMap((a) => (a ? [a.family] : [])),
  )
  const owner = await reserve(ctx, p, false, !parents)
  // A busy request gets a vector match immediately. Limit queue residence
  // separately from the 25s generation window, which begins on dispatch.
  const busy = !!owner && !parents && (await outstanding(ctx)).length > proverCount
  const deadline = now + (busy ? 120000 : 20000)
  const commission = await ctx.db.insert('commissions', {
    player: p._id,
    profile: p.fingerprint,
    nonce,
    family,
    history: p.recent,
    version: 'QED1',
    status: 'queued',
    draftCount: 0,
    deadline,
    test,
    parents,
    owner: owner ?? undefined,
    reason: !owner ? 'budget' : busy ? 'busy' : undefined,
  })
  if (owner) {
    await ctx.db.patch('players', p._id, { bag, assigned })
    await ctx.db.patch('owners', owner, { commission })
  }
  // A library fallback still counts as an admitted commission.
  await ctx.db.patch('budget', budget._id, { commissions: budget.commissions + 1 })
  await ctx.scheduler.runAt(owner && !busy ? deadline : now, internal.commission.fallbackIfLate, {
    commission,
  })
  await ctx.scheduler.runAt(deadline + 5000, internal.commission.expire, { commission })
  return { id: commission }
}
export const summon = mutation({
  args: { token: v.string(), nonce: v.string() },
  handler: async (ctx, { token, nonce }): Promise<SummonResult> => {
    const p = await requirePlayer(ctx, token)
    if (p.deaths < 1 || !/^[a-f0-9]{32}$/.test(nonce)) throw Error('One verified death required')
    return await request(ctx, p, nonce)
  },
})
export const dispatchQueued = internalMutation({
  args: { owner: oid },
  handler: async (ctx, { owner }) => {
    const o = await ctx.db.get('owners', owner)
    if (!o?.commission || o.done) return
    const c = await ctx.db.get('commissions', o.commission)
    const now = Date.now()
    if (
      !c ||
      c.owner !== owner ||
      c.reason !== 'busy' ||
      c.finished ||
      c.dispatched ||
      now >= c.deadline + 5000
    )
      return
    await ctx.db.patch('commissions', c._id, { dispatched: now, deadline: now + 20000 })
    await ctx.scheduler.runAt(now + 25000, internal.commission.expire, { commission: c._id })
    if (!c.selected)
      await ctx.scheduler.runAt(now + 20000, internal.commission.fallbackIfLate, { commission: c._id })
  },
})
export const job = internalQuery({
  args: { owner: oid },
  handler: async (ctx, { owner }) => {
    const o = await ctx.db.get('owners', owner)
    if (!o || o.done || (!o.commission && Date.now() >= o.expires)) return null
    if (!o.commission) return { waiting: true as const }
    const c = (await ctx.db.get('commissions', o.commission))!
    if (c.finished || Date.now() >= c.deadline + 5000) return null
    const seeds = await ctx.db.query('attacks').withIndex('by_number').take(12)
    const recent = await Promise.all(
      (c.history ?? []).map(async (id) => {
        const a = (await ctx.db.get('attacks', id))!
        return { score: scoreOf(a), peak: a.proof.peak, motif: a.motif }
      }),
    )
    const titles = (await ctx.db.query('attacks').withIndex('by_number').order('desc').take(32)).map(
      (a) => a.title,
    )
    return { waiting: false as const, c, seeds: seeds.map((a) => a.dangerVec), recent, titles }
  },
})
export const bind = internalMutation({
  args: { owner: oid, slot: v.id('sandboxes'), generation: v.number() },
  handler: async (ctx, { owner, slot, generation }) => {
    const o = await ctx.db.get('owners', owner),
      s = await ctx.db.get('sandboxes', slot)
    if (
      !o ||
      o.done ||
      o.lease ||
      s?.state !== 'leased' ||
      s.generation !== generation ||
      s.job !== 'architect-' + owner
    )
      throw Error('Lease mismatch')
    await ctx.db.patch('owners', owner, { ready: Date.now(), lease: slot, generation })
  },
})
async function active(ctx: MutationCtx, commission: Id<'commissions'>, writing = false) {
  const c = await ctx.db.get('commissions', commission)
  if (!c?.owner || c.finished || c.version !== 'QED1' || Date.now() >= c.deadline + 5000)
    throw Error('Commission closed')
  const o = await ctx.db.get('owners', c.owner)
  // Streaming can overlap creation. Rejection and publication still require a bound lease.
  if (writing && o && !o.done && o.commission === commission && !o.lease) return c
  const s = o?.lease && (await ctx.db.get('sandboxes', o.lease))
  if (
    !o ||
    o.done ||
    o.commission !== commission ||
    s?.state !== 'leased' ||
    o.generation !== s.generation
  )
    throw Error('Lost lease')
  return c
}
export const begin = internalMutation({
  args: { commission: cid },
  handler: async (ctx, { commission }) => {
    const c = await active(ctx, commission, true)
    if (c.draftCount >= 3) throw Error('Attempt limit')
    const ordinal = c.draftCount + 1,
      streamId = await streams.createStream(ctx)
    const draft = await ctx.db.insert('drafts', {
      commission,
      ordinal,
      streamId,
      code: '',
      nextChunk: 0,
      status: 'writing',
    })
    await ctx.db.patch('commissions', commission, {
      draftCount: ordinal,
      status: c.selected ? 'library' : 'writing',
    })
    return { draft, ordinal, streamId }
  },
})
const did = v.id('drafts')
export const chunk = internalMutation({
  args: {
    commission: cid,
    draft: did,
    streamId: v.string(),
    index: v.number(),
    text: v.string(),
    final: v.boolean(),
  },
  handler: async (ctx, { commission, draft, streamId, index, text, final }) => {
    const c = await active(ctx, commission, true),
      d = await ctx.db.get('drafts', draft)
    if (
      d?.commission !== commission ||
      d.ordinal !== c.draftCount ||
      d.streamId !== streamId ||
      d.nextChunk !== index ||
      d.status !== 'writing'
    )
      throw Error('Stale stream')
    const code = d.code + text
    if (new TextEncoder().encode(code).length > 8192) throw Error('Oversized source')
    await ctx.runMutation(components.persistentTextStreaming.lib.addChunk, { streamId, text, final })
    await ctx.db.patch('drafts', draft, {
      code,
      nextChunk: index + 1,
      firstChunk: d.firstChunk ?? Date.now(),
      status: final ? 'proving' : 'writing',
    })
    if (final && !c.selected) await ctx.db.patch('commissions', commission, { status: 'proving' })
  },
})
export const reject = internalMutation({
  args: {
    commission: cid,
    draft: did,
    failure,
    countBytes: v.optional(v.bytes()),
    elapsedMs: v.optional(v.number()),
  },
  handler: async (ctx, { draft, commission, ...info }) => {
    const c = await active(ctx, commission),
      d = await ctx.db.get('drafts', draft)
    if (
      d?.commission !== commission ||
      d.ordinal !== c.draftCount ||
      d.status !== 'proving' ||
      (info.countBytes && info.countBytes.byteLength !== 2400)
    )
      throw Error('Draft mismatch')
    const counts = info.countBytes ? await ctx.storage.store(new Blob([info.countBytes])) : undefined
    await ctx.db.patch('drafts', draft, { ...info, counts, status: 'rejected' })
  },
})
export const fallbackIfLate = internalAction({
  args: { commission: cid },
  handler: async (ctx, { commission }) => {
    const c = await ctx.runQuery(internal.commission.pending, { commission })
    if (!c) return
    let ids: Id<'attacks'>[] = [],
      searched = false
    try {
      const matches = await ctx.vectorSearch('attacks', 'by_danger', {
        vector: matchVector(c.profile),
        limit: 24,
        filter: (q) => q.or(q.eq('status', 'proven'), q.eq('status', 'legendary')),
      })
      ids = matches.map((m) => m._id)
      searched = true
    } finally {
      await ctx.runMutation(internal.commission.select, { commission, ids, searched })
    }
  },
})
export const pending = internalQuery({
  args: { commission: cid },
  handler: async (ctx, { commission }) => {
    const c = await ctx.db.get('commissions', commission)
    return c && !c.selected && !c.parents && c.version === 'QED1' ? c : null
  },
})
export const select = internalMutation({
  args: { commission: cid, ids: v.array(v.id('attacks')), searched: v.boolean() },
  handler: async (ctx, { commission, ids, searched }) => {
    const c = await ctx.db.get('commissions', commission)
    if (!c || c.selected || c.version !== 'QED1' || c.parents || (!c.reason && Date.now() < c.deadline))
      return
    const p = (await ctx.db.get('players', c.player))!
    const recent = new Set(
      await Promise.all(p.recent.map(async (id) => (await ctx.db.get('attacks', id))?.motif)),
    )
    const options: Attack[] = []
    for (const id of ids.slice(0, 24)) {
      const a = await ctx.db.get('attacks', id)
      if (
        a?.version === c.version &&
        (a.status === 'legendary' || a.status === 'proven') &&
        !recent.has(a.motif)
      )
        options.push(a)
    }
    if (!options.length)
      options.push(
        ...(await ctx.db.query('attacks').withIndex('by_number').take(12)).filter(
          (a) =>
            a.version === c.version &&
            a.author === 'seed' &&
            a.status !== 'retired' &&
            !recent.has(a.motif),
        ),
      )
    const profile = matchVector(c.profile)
    const [a] = options.sort(
      (a, b) => cosine(profile, b.matchVec) - cosine(profile, a.matchVec) || a.number - b.number,
    )
    const now = Date.now()
    await ctx.db.patch('commissions', commission, {
      selected: a?._id,
      fallbackAt: now,
      status: a ? 'library' : 'failed',
      searched,
      vectorMatches: ids.length,
      fromVector: !!a && ids.includes(a._id),
      finished: c.owner ? c.finished : now,
      reason: c.reason ?? 'deadline',
    })
    if (a && !c.late && (await latest(ctx, p._id))?._id === commission)
      await ctx.db.patch('players', p._id, { next: a._id })
  },
})
const metrics = {
  lift: v.number(),
  quadrantLift: v.number(),
  quadrant: v.number(),
  novelty: v.number(),
  targeting: v.number(),
  baseline: v.number(),
}
export const publish = internalMutation({
  args: {
    commission: cid,
    draft: did,
    hash: v.string(),
    scoreJson: v.string(),
    proof,
    dangerVec: vector,
    timeline: v.bytes(),
    witness: v.bytes(),
    river: v.bytes(),
    countBytes: v.bytes(),
    ...metrics,
  },
  handler: async (
    ctx,
    {
      commission,
      draft,
      hash,
      scoreJson,
      proof,
      dangerVec,
      timeline,
      witness,
      river,
      countBytes,
      ...metrics
    },
  ) => {
    const c = await active(ctx, commission),
      d = await ctx.db.get('drafts', draft)
    if (d?.commission !== commission || d.ordinal !== c.draftCount || d.status !== 'proving' || !d.code)
      throw Error('Draft closed')
    const p = (await ctx.db.get('players', c.player))!
    const score: Score = JSON.parse(scoreJson)
    if (
      score.family !== c.family ||
      !Number.isFinite(metrics.lift) ||
      metrics.lift <= 1 ||
      !Number.isFinite(metrics.novelty) ||
      metrics.novelty < 0.2 ||
      proof.frames !== 1200 ||
      proof.idleHit > 360 ||
      proof.marginPx <= 0 ||
      proof.peak > 800 ||
      river.byteLength > 150000 ||
      proof.riverBytes !== river.byteLength ||
      witness.byteLength !== 4800 ||
      countBytes.byteLength !== 2400 ||
      timeline.byteLength > 2000000
    )
      throw Error('Invalid proof')
    checkVector(dangerVec)
    const history = await Promise.all(
      p.recent.map(async (id) => scoreOf((await ctx.db.get('attacks', id))!)),
    )
    // A run can settle during generation. Only an actual motif collision invalidates this draft.
    if (history.some((s) => motif(s) === motif(score))) return 'repeated motif'
    if (
      await ctx.db
        .query('attacks')
        .withIndex('by_hash', (q) => q.eq('proofHash', hash))
        .unique()
    )
      return 'duplicate proof'
    if (JSON.stringify(compile(score)) !== new TextDecoder().decode(timeline))
      throw Error('Timeline mismatch')
    const seq = (await ctx.db
      .query('sequences')
      .withIndex('by_key', (q) => q.eq('key', 'lemma'))
      .unique())!
    const number = seq.next
    const title =
      d.code.match(/^\s*\/\/\s*([A-Za-z][A-Za-z '-]{2,26})\s*$/m)?.[1]?.trim() ?? 'Variation ' + number
    const key = (name: string) =>
      name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .replace(/s$/, '')
    const titles = await ctx.db.query('attacks').withIndex('by_number').order('desc').take(32)
    if (titles.some((a) => key(a.title) === key(title))) return 'repeated title'
    await ctx.db.patch('sequences', seq._id, { next: number + 1 })
    const store = (b: ArrayBuffer) =>
      ctx.storage.store(new Blob([b], { type: 'application/octet-stream' }))
    const files = {
      timeline: await store(timeline),
      counts: await store(countBytes),
      river: await store(river),
      witness: await store(witness),
    }
    const attack = await ctx.db.insert('attacks', {
      number,
      title,
      family: c.family,
      motif: motif(score),
      author: c.parents ? 'evolve' : 'architect',
      owner: p._id,
      parents: c.parents ?? [],
      code: d.code,
      scoreJson,
      codeHash: await sha(d.code),
      version: c.version,
      proofHash: hash,
      proof,
      ...files,
      dangerVec,
      matchVec: matchVector(dangerVec),
      lift: metrics.lift,
      quadrant: metrics.quadrant,
      quadrantLift: metrics.quadrantLift,
      novelty: metrics.novelty,
      status: c.parents ? 'review' : 'proven',
    })
    await ctx.db.patch('drafts', draft, {
      ...metrics,
      proofHash: hash,
      countBytes,
      counts: files.counts,
      elapsedMs: proof.elapsedMs,
      status: 'proven',
    })
    const finished = Date.now()
    const late = !c.parents && (finished >= c.deadline || !!c.selected)
    await ctx.db.patch(
      'commissions',
      commission,
      late ? { finished, late: attack } : { finished, selected: attack, status: 'ready' },
    )
    if (!c.parents && (await latest(ctx, p._id))?._id === commission)
      await ctx.db.patch('players', c.player, { next: attack })
    return null
  },
})
async function endDraft(ctx: MutationCtx, id: Id<'commissions'>, timeout: boolean) {
  const [d] = await drafts(ctx, id)
  if (!d || !['writing', 'proving'].includes(d.status)) return
  if (d.status === 'writing')
    await ctx.runMutation(components.persistentTextStreaming.lib.setStreamStatus, {
      streamId: d.streamId,
      status: timeout ? 'timeout' : 'error',
    })
  await ctx.db.patch('drafts', d._id, {
    status: 'error',
    failure: {
      reason: timeout ? 'timeout' : 'budget',
      detail: timeout ? 'Deadline' : 'Provider unavailable',
    },
  })
}
export const expire = internalMutation({
  args: { commission: cid },
  handler: async (ctx, { commission }) => {
    const c = await ctx.db.get('commissions', commission)
    if (!c || c.finished || Date.now() < c.deadline + 5000) return
    await endDraft(ctx, commission, true)
    await ctx.db.patch('commissions', commission, {
      finished: Date.now(),
      reason: c.reason ?? 'deadline',
      status: c.selected ? 'library' : 'failed',
    })
    if (!c.selected && !c.parents)
      await ctx.scheduler.runAfter(0, internal.commission.fallbackIfLate, { commission })
  },
})
export const complete = internalMutation({
  args: vOnCompleteArgs(v.object({ owner: oid })),
  handler: async (ctx, { context: { owner }, workId, result }) => {
    const o = await ctx.db.get('owners', owner)
    if (!o || o.done || o.workId !== workId) return
    const c = o.commission && (await ctx.db.get('commissions', o.commission))
    const b = await ledger(ctx, o.day)
    const used = result.kind === 'success' ? result.returnValue?.tokens : o.reserved
    const tokens = Number.isFinite(used) ? used : o.reserved
    await ctx.db.patch('budget', b._id, {
      tokensUsed: b.tokensUsed + tokens,
      tokensReserved: b.tokensReserved - o.reserved,
    })
    await ctx.db.patch('owners', owner, { done: true })
    if (!c) return
    if (!c.finished) {
      await endDraft(ctx, c._id, Date.now() >= c.deadline + 5000)
      const reason = result.kind === 'success' ? result.returnValue?.reason : result.kind
      await ctx.db.patch('commissions', c._id, {
        tokens,
        finished: Date.now(),
        reason: c.reason ?? reason ?? 'no proof',
        status: c.selected
          ? 'library'
          : reason === 'provider' && Date.now() < c.deadline
            ? 'queued'
            : 'failed',
      })
      if (!c.selected && !c.parents && reason !== 'provider')
        await ctx.scheduler.runAfter(0, internal.commission.fallbackIfLate, { commission: c._id })
    } else await ctx.db.patch('commissions', c._id, { tokens })
  },
})
export function readable(a: Attack) {
  return {
    number: a.number,
    title: a.title,
    score: scoreOf(a),
    source: a.code,
    version: a.version,
    hash: a.proofHash,
    novelty: a.novelty,
    lift: a.lift,
    quadrant: a.quadrant,
    quadrantLift: a.quadrantLift,
    author: a.author,
    narrowestFrame: a.proof.narrowestFrame,
    elapsedMs: a.proof.elapsedMs,
  }
}
export const view = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const { player: p } = await session(ctx, token)
    if (!p) return null
    const c = await latest(ctx, p._id)
    if (!c) return null
    const [d, prev] = await drafts(ctx, c._id)
    const body = d ? await streams.getStreamBody(ctx, d.streamId as StreamId) : null
    const attack = c.selected ? await ctx.db.get('attacks', c.selected) : null
    const late = c.late ? await ctx.db.get('attacks', c.late) : null
    return {
      id: c._id,
      status: c.status,
      awaitingLate: c.status === 'library' && !c.finished,
      reason: c.reason,
      family: c.family,
      source: body?.text ?? '',
      stream: body?.status,
      draft: d?.status,
      ordinal: d?.ordinal,
      previous: prev?.code || undefined,
      interrupted: (d?.failure ? d : prev)?.status === 'error',
      failure: d?.failure ?? prev?.failure,
      counts: d?.countBytes ?? prev?.countBytes,
      elapsedMs: d?.elapsedMs ?? prev?.elapsedMs,
      selected: attack?.number,
      attack: attack && readable(attack),
      late: late && readable(late),
    }
  },
})

export const interrupted = internalMutation({
  args: { commission: cid, draft: did },
  handler: async (ctx, { commission, draft }) => {
    const c = await active(ctx, commission, true)
    const d = await ctx.db.get('drafts', draft)
    if (d?.commission === commission && d.ordinal === c.draftCount && d.status === 'writing')
      await endDraft(ctx, commission, true)
  },
})
