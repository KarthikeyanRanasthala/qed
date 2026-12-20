import { v } from 'convex/values'
import { internalMutation, internalQuery, env } from './_generated/server'
import { request, readable } from './commission'
import { sha } from './players'
import { dayOf } from './sandboxes'
import type { Id } from './_generated/dataModel'

// A single proposed child per idle night. Review is separate from promotion.
export const propose = internalMutation({
  args: {},
  handler: async (ctx): Promise<Id<'commissions'> | null> => {
    if (env.QED_EVOLVE !== '1') return null
    if ((await ctx.db.query('sandboxes').take(5)).some((s) => s.state !== 'free')) return null
    for (const status of ['queued', 'writing', 'proving'] as const)
      if (
        await ctx.db
          .query('commissions')
          .withIndex('by_status', (q) => q.eq('status', status))
          .first()
      )
        return null
    const candidates = await ctx.db
      .query('attacks')
      .withIndex('by_status', (q) => q.eq('status', 'proven'))
      .order('desc')
      .take(24)
    if (candidates.length < 2) return null
    const a = candidates[0],
      b = candidates.find((x) => x.family !== a.family)
    if (!b) return null
    const parents = [a._id, b._id],
      day = dayOf(Date.now()),
      sessionHash = await sha('nightly-' + day)
    if (
      await ctx.db
        .query('players')
        .withIndex('by_session', (q) => q.eq('sessionHash', sessionHash))
        .unique()
    )
      return null
    const profile = Array(24).fill(0)
    profile[Date.now() % 2 ? 12 : 15] = 1
    const player = await ctx.db.insert('players', {
      handle: 'Nightly',
      sessionHash,
      recent: parents,
      fingerprint: profile,
      samples: 0,
      deaths: 0,
    })
    return (await request(ctx, (await ctx.db.get('players', player))!, day, undefined, parents)).id
  },
})
// The reviewer needs the original scores and hashes to compare silhouettes.
export const pending = internalQuery({
  args: {},
  handler: async (ctx) => {
    const candidates = await ctx.db
      .query('attacks')
      .withIndex('by_status', (q) => q.eq('status', 'review'))
      .order('desc')
      .take(10)
    return Promise.all(
      candidates.map(async (a) => ({
        child: readable(a),
        proof: a.proof,
        parents: await Promise.all(
          a.parents.map(async (id) => readable((await ctx.db.get('attacks', id))!)),
        ),
      })),
    )
  },
})
export const review = internalMutation({
  args: { number: v.number(), proofHash: v.string(), approve: v.boolean() },
  handler: async (ctx, { number, proofHash, approve }) => {
    const a = await ctx.db
      .query('attacks')
      .withIndex('by_number', (q) => q.eq('number', number))
      .unique()
    if (
      !a ||
      a.author !== 'evolve' ||
      a.status !== 'review' ||
      a.proofHash !== proofHash ||
      !a.novelty ||
      a.novelty < 0.2 ||
      a.proof.idleHit > 360 ||
      a.proof.marginPx <= 0
    )
      throw Error('Review target changed')
    await ctx.db.patch('attacks', a._id, { status: approve ? 'legendary' : 'retired' })
  },
})
