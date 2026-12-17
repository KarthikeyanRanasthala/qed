import { v } from 'convex/values'
import { query, internalMutation, internalQuery, type QueryCtx } from './_generated/server'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { ranks } from './components'
import { readable } from './commission'
import { session } from './players'

const summary = ({ number, title, family, version, proofHash, status }: Doc<'attacks'>) => ({
  number,
  title,
  family,
  version,
  proofHash,
  status,
})
async function lookup(ctx: QueryCtx, number: number) {
  return await ctx.db
    .query('attacks')
    .withIndex('by_number', (q) => q.eq('number', number))
    .unique()
}
async function handle(ctx: QueryCtx, id: Id<'players'>) {
  return (await ctx.db.get('players', id))?.handle ?? 'Anonymous'
}
async function counts(ctx: QueryCtx, namespace: Id<'attacks'>) {
  const [kills, clears] = await Promise.all(
    [false, true].map((cleared) => ranks.count(ctx, { namespace, bounds: { prefix: [cleared] } })),
  )
  return { kills, clears }
}
export const list = query({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query('attacks').withIndex('by_number').take(64))
      .filter((a) => a.status !== 'retired' && a.status !== 'review')
      .map(summary),
})
export const current = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const { player } = await session(ctx, token)
    const current = player?.current ? await ctx.db.get('attacks', player.current) : await lookup(ctx, 1)
    const next = player?.next ? await ctx.db.get('attacks', player.next) : null
    return { current: current && summary(current), next: next && summary(next) }
  },
})
export const paper = query({
  args: { number: v.number() },
  handler: async (ctx, { number }) => {
    const a = await lookup(ctx, number)
    if (!a || a.status === 'retired' || a.status === 'review') return null
    const first = await ctx.db
      .query('firstClears')
      .withIndex('by_attack', (q) => q.eq('attack', a._id))
      .unique()
    const scores = await ranks.paginate(ctx, { namespace: a._id, order: 'desc', pageSize: 5 })
    const leaders = await Promise.all(
      scores.page.map(async ({ id }) => {
        const r = (await ctx.db.get('runs', id))!
        return { handle: await handle(ctx, r.player), frames: r.survivedFrames, cleared: r.cleared }
      }),
    )
    return {
      ...summary(a),
      ...(await counts(ctx, a._id)),
      proof: a.proof,
      code: a.code,
      leaders,
      first: first ? { handle: await handle(ctx, first.player), at: first.at } : null,
    }
  },
})
export const recent = query({
  args: {},
  handler: async (ctx) => {
    const runs = await ctx.db
      .query('runs')
      .withIndex('by_verified', (q) => q.eq('verified', 'ok'))
      .order('desc')
      .take(8)
    return await Promise.all(
      runs.map(async (r) => {
        const a = (await ctx.db.get('attacks', r.attack))!
        return {
          number: a.number,
          title: a.title,
          family: a.family,
          handle: await handle(ctx, r.player),
          cleared: r.cleared!,
          frames: r.survivedFrames!,
          at: r.verifiedAt!,
        }
      }),
    )
  },
})
export const lookupByShare = query({
  args: { shareId: v.string() },
  handler: async (ctx, { shareId }) => {
    if (!/^[a-f0-9]{32}$/.test(shareId)) return null
    const r = await ctx.db
      .query('runs')
      .withIndex('by_share', (q) => q.eq('shareId', shareId))
      .unique()
    if (!r?.sharedLog || r.verified !== 'ok') return null
    const a = await ctx.db.get('attacks', r.attack)
    if (!a || a.proofHash !== r.proofHash || a.version !== r.version) return null
    return {
      ...summary(a),
      delivery: a.number > 12 ? readable(a) : undefined,
      inputs: r.sharedLog,
      nonce: r.nonce,
      handle: await handle(ctx, r.player),
      cleared: r.cleared!,
      survivedFrames: r.survivedFrames!,
    }
  },
})
export const rollup = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const batch = await ctx.db.query('attacks').withIndex('by_number').paginate({ cursor, numItems: 16 })
    for (const a of batch.page) {
      const row = await ctx.db
        .query('rollups')
        .withIndex('by_attack', (q) => q.eq('attack', a._id))
        .unique()
      const fields = { ...(await counts(ctx, a._id)), at: Date.now() }
      const played = fields.clears + fields.kills
      if (
        a.author !== 'seed' &&
        a.status !== 'review' &&
        a.status !== 'retired' &&
        played >= 200 &&
        fields.kills / played < 0.05
      )
        await ctx.db.patch('attacks', a._id, { status: 'retired' })
      if (row) await ctx.db.patch('rollups', row._id, fields)
      else await ctx.db.insert('rollups', { attack: a._id, ...fields })
    }
    if (!batch.isDone)
      await ctx.scheduler.runAfter(0, internal.attacks.rollup, { cursor: batch.continueCursor })
  },
})
export const audit = internalQuery({
  args: { number: v.number() },
  handler: async (ctx, { number }) => {
    const a = (await lookup(ctx, number))!
    const engraved = await ctx.db
      .query('firstClears')
      .withIndex('by_attack', (q) => q.eq('attack', a._id))
      .take(2)
    const checkpoint = await ctx.db
      .query('rollups')
      .withIndex('by_attack', (q) => q.eq('attack', a._id))
      .unique()
    return {
      engravings: engraved.length,
      ...(await counts(ctx, a._id)),
      checkpoint: checkpoint?.clears ?? null,
    }
  },
})
