// Admin-only fixtures. Only local verification enables QED_DRILLS. Every trial
// still passes through the ordinary player limiter, lease owner and publisher.
import { v } from 'convex/values'
import { internalMutation, internalQuery, env } from './_generated/server'
import { request, readable, reserve } from './commission'
import { checkVector, sha } from './players'
import { vector } from './schema'
import type { Id } from './_generated/dataModel'
function local() {
  if (env.QED_DRILLS !== '1' || env.LLM_BASE_URL !== 'http://127.0.0.1:4000/v1')
    throw Error('Local trials disabled')
}
const cid = v.id('commissions')
export const start = internalMutation({
  args: {
    warm: v.optional(v.boolean()),
    cases: v.array(
      v.object({
        profile: vector,
        previous: v.optional(cid),
        renew: v.boolean(),
        test: v.optional(v.union(v.literal('repair'), v.literal('outage'), v.literal('late'))),
      }),
    ),
  },
  handler: async (ctx, { cases, warm }): Promise<(string | null)[]> => {
    local()
    if (cases.length > 3) throw Error('Parallelism')
    const ids = []
    for (const { profile, previous, renew, test } of cases) {
      checkVector(profile)
      const prev = previous && (await ctx.db.get('commissions', previous))
      const last = prev && (await ctx.db.get('players', prev.player))
      if (last && last.handle !== 'Trial') throw Error('Synthetic sessions only')
      const personal = prev?.late ?? (prev?.status === 'ready' ? prev.selected : undefined)
      const recent =
        personal && last?.recent.at(-1) !== personal
          ? [...(last?.recent ?? []), personal].slice(-6)
          : (last?.recent ?? [])
      let player = last?._id
      if (!player || renew) {
        player = await ctx.db.insert('players', {
          sessionHash: await sha(crypto.randomUUID()),
          handle: 'Trial',
          fingerprint: profile,
          samples: 1200,
          deaths: 2,
          recent,
          bag: last?.bag,
          assigned: last?.assigned,
        })
      } else await ctx.db.patch('players', player, { recent })
      const p = (await ctx.db.get('players', player))!
      if (warm) {
        const owner = await reserve(ctx, p, true)
        if (!owner) throw Error('Capacity denied')
        ids.push(owner)
      } else ids.push((await request(ctx, p, crypto.randomUUID().replaceAll('-', ''), test)).id)
    }
    return ids
  },
})
export const results = internalQuery({
  args: { ids: v.array(cid) },
  handler: async (ctx, { ids }) => {
    local()
    return await Promise.all(
      ids.slice(0, 17).map(async (id) => {
        const c = (await ctx.db.get('commissions', id))!
        const o = c.owner ? await ctx.db.get('owners', c.owner) : null
        const ds = await ctx.db
          .query('drafts')
          .withIndex('by_commission', (q) => q.eq('commission', id))
          .take(3)
        const a = c.late ?? (c.status === 'ready' ? c.selected : undefined)
        const attack = a && (await ctx.db.get('attacks', a))
        const base = c.reason === 'busy' ? Math.floor(c._creationTime) : c.deadline - 20000
        return {
          status: c.status,
          family: c.family,
          done: !!c.selected && (!o || !!o.done),
          reason: c.reason,
          attempts: ds.map((d) => ({
            status: d.status,
            code: d.code,
            chunks: d.nextChunk,
            failure: d.failure,
            ms: d.elapsedMs,
            counts: !!d.countBytes,
          })),
          ms: attack && c.finished ? c.finished - base : null,
          queuedMs: c.dispatched ? c.dispatched - base : undefined,
          firstChunkMs: ds[0]?.firstChunk ? ds[0].firstChunk - base : undefined,
          readyMs: o?.ready ? o.ready - base : null,
          late: !!c.late,
          nextMatchesLate: c.late ? (await ctx.db.get('players', c.player))?.next === c.late : undefined,
          fallbackMs: c.fallbackAt ? c.fallbackAt - base : null,
          searched: c.searched,
          vectorMatches: c.vectorMatches,
          fromVector: c.fromVector,
          selected: c.selected ? (await ctx.db.get('attacks', c.selected))?.number : undefined,
          tokens: c.tokens,
          attack: attack ? readable(attack) : null,
        }
      }),
    )
  },
})

const owners = v.array(v.id('owners'))
export const heat = internalQuery({
  args: { owners },
  handler: async (ctx, { owners }) => {
    local()
    return await Promise.all(
      owners.map(async (id) => {
        const o = (await ctx.db.get('owners', id))!
        return o.done ? -1 : o.ready ? o.ready - o._creationTime : 0
      }),
    )
  },
})
export const commission = internalMutation({
  args: { owners },
  handler: async (ctx, { owners }): Promise<Id<'commissions'>[]> => {
    local()
    const ids = []
    for (const id of owners) {
      const o = (await ctx.db.get('owners', id))!,
        p = (await ctx.db.get('players', o.player))!
      if (p.handle !== 'Trial' || p.owner !== id || o.commission) throw Error('Trial owner mismatch')
      const { id: commission } = await request(ctx, p, crypto.randomUUID().replaceAll('-', ''))
      if (!commission) throw Error('Trial commission denied')
      ids.push(commission)
    }
    return ids
  },
})
