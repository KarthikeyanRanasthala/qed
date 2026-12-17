import { v } from 'convex/values'
import { mutation, query, type QueryCtx, type MutationCtx } from './_generated/server'
import type { Doc } from './_generated/dataModel'
export function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
export async function sha(data: string | ArrayBuffer) {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        typeof data === 'string' ? new TextEncoder().encode(data) : data,
      ),
    ),
  )
}
export function checkVector(x: number[]) {
  if (x.length !== 24 || x.some((n) => !Number.isFinite(n) || n < 0 || n > 1))
    throw Error('Invalid feature vector')
}
export async function session(ctx: QueryCtx, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid session')
  const sessionHash = await sha(token)
  const player = await ctx.db
    .query('players')
    .withIndex('by_session', (q) => q.eq('sessionHash', sessionHash))
    .unique()
  return { player, sessionHash }
}
export async function requirePlayer(ctx: QueryCtx, token: string) {
  const { player } = await session(ctx, token)
  if (!player) throw Error('Session unavailable')
  return player
}
export const open = mutation({
  args: { token: v.string(), handle: v.optional(v.string()) },
  handler: async (ctx, { token, handle }) => {
    const { player, sessionHash } = await session(ctx, token)
    if (handle !== undefined && !/^[a-z0-9_-]{2,20}$/i.test(handle)) throw Error('Invalid handle')
    if (player) {
      if (handle) await ctx.db.patch('players', player._id, { handle })
      return handle ?? player.handle
    }
    const name = handle ?? 'Quill-' + crypto.randomUUID().slice(0, 6)
    const first = await ctx.db
      .query('attacks')
      .withIndex('by_number', (q) => q.eq('number', 1))
      .unique()
    await ctx.db.insert('players', {
      sessionHash,
      handle: name,
      fingerprint: Array(24).fill(0),
      samples: 0,
      deaths: 0,
      recent: [],
      current: first?._id,
    })
    return name
  },
})
export const me = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const { player: p } = await session(ctx, token)
    return p
      ? { handle: p.handle, deaths: p.deaths, samples: p.samples, fingerprint: p.fingerprint }
      : null
  },
})
export async function record(ctx: MutationCtx, r: Doc<'runs'>, features: number[]) {
  checkVector(features)
  const p = await ctx.db.get('players', r.player)
  if (!p) throw Error('Missing player')
  const sampleCount = r.survivedFrames! + Number(!r.cleared)
  const samples = p.samples + sampleCount
  const fingerprint = features.map(
    (value, i) => (p.fingerprint[i] * p.samples + sampleCount * value) / samples,
  )
  await ctx.db.patch('players', p._id, {
    samples,
    fingerprint,
    deaths: p.deaths + Number(!r.cleared),
    recent: [...p.recent, r.attack].slice(-6),
    current: r.attack,
  })
}
