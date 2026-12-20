import { v } from 'convex/values'
import { internalMutation, internalQuery, env, type MutationCtx } from './_generated/server'
import { slot } from './schema'
import type { Doc } from './_generated/dataModel'
import { admit, sizes, slots } from './capacity'
export const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)
export async function ledger(ctx: MutationCtx, day: string) {
  const row = await ctx.db
    .query('budget')
    .withIndex('by_day', (q) => q.eq('day', day))
    .unique()
  if (row) return row
  const id = await ctx.db.insert('budget', {
    day,
    commissions: 0,
    tokensReserved: 0,
    tokensUsed: 0,
    cpuReserved: 0,
    cpuSeconds: 0,
  })
  return (await ctx.db.get('budget', id))!
}
export const init = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query('sandboxes').take(slots.length + 1)
    if (rows.some((r) => r.cpu !== sizes[r.slot]) && rows.some((r) => r.state !== 'free'))
      throw Error('Drain active leases before resizing the pool')
    for (const [k, cpu] of Object.entries(sizes)) {
      const slot = k as keyof typeof sizes
      const row = await ctx.db
        .query('sandboxes')
        .withIndex('by_slot', (q) => q.eq('slot', slot))
        .unique()
      if (!row)
        await ctx.db.insert('sandboxes', {
          slot,
          cpu,
          generation: 0,
          state: 'free',
          lastUsed: Date.now(),
        })
      else if (row.cpu !== cpu) await ctx.db.patch('sandboxes', row._id, { cpu })
    }
  },
})
export const status = internalQuery({
  args: { day: v.string() },
  handler: async (ctx, { day }) => ({
    slots: await ctx.db.query('sandboxes').take(slots.length + 1),
    budget: await ctx.db
      .query('budget')
      .withIndex('by_day', (q) => q.eq('day', day))
      .unique(),
    owner: !!env.QED_OWNER,
    tokenCap: Number(env.QED_TOKEN_CAP) || 0,
    cap: Number(env.QED_CPU_CAP) || 0,
  }),
})
export type Lease = { id: Doc<'sandboxes'>['_id']; name: string; generation: number; cpu: number }
const lease = { id: v.id('sandboxes'), name: v.string(), generation: v.number(), cpu: v.number() }
export const reserve = internalMutation({
  args: {
    slot: v.union(slot, v.literal('prove')),
    job: v.string(),
    seen: v.number(),
    inventory: v.array(v.object({ name: v.string(), cpu: v.number(), owned: v.boolean() })),
  },
  handler: async (ctx, { slot, job, seen, inventory }): Promise<Lease | null> => {
    const now = Date.now(),
      day = dayOf(now)
    if (!env.QED_OWNER || !env.DAYTONA_API_KEY) throw Error('Referee disabled')
    const rows = await ctx.db.query('sandboxes').take(slots.length + 1)
    // A worker finishing deletion or a quarantined slot can make actual
    // capacity smaller than Workpool parallelism. Never displace its lease.
    if (slot === 'prove' && !rows.some((s) => s.slot.startsWith('prove') && s.state === 'free'))
      return null
    if (slot === 'evolve0' && rows.some((s) => s.state !== 'free'))
      throw Error('Interactive work has priority')
    const { row, peak } = admit(rows, inventory, slot, job, seen, now)
    const budget = await ledger(ctx, day)
    const reserved = row.cpu * 300
    const cap = Number(env.QED_CPU_CAP)
    // Only the internal, one-off calibration job is allowed before a cap is configured.
    if (
      (job !== 'calibration' || env.QED_CPU_CAP !== undefined) &&
      (!Number.isFinite(cap) || cap <= 0 || budget.cpuSeconds + budget.cpuReserved + reserved > cap)
    )
      throw Error('CPU allowance unavailable')
    const generation = row.generation + 1,
      name = 'qed-' + row.slot + '-' + crypto.randomUUID()
    await ctx.db.patch('budget', budget._id, {
      cpuReserved: budget.cpuReserved + reserved,
      peak: Math.max(peak, budget.peak ?? 0),
      totalReserved: (budget.totalReserved ?? 0) + reserved,
    })
    await ctx.db.patch('sandboxes', row._id, {
      state: 'creating',
      generation,
      name,
      job,
      day,
      reserved,
      started: now,
      expires: now + 300000,
      lastUsed: now,
    })
    return { id: row._id, name, generation, cpu: row.cpu }
  },
})
export const transition = internalMutation({
  args: {
    ...lease,
    step: v.union(
      v.literal('warm'),
      v.literal('leased'),
      v.literal('deleting'),
      v.literal('quarantined'),
      v.literal('free'),
    ),
    remoteId: v.optional(v.string()),
  },
  handler: async (ctx, { id, generation, name, cpu, step, remoteId }) => {
    const row = await ctx.db.get('sandboxes', id)
    if (
      !row ||
      generation !== row.generation ||
      row.name !== name ||
      row.cpu !== cpu ||
      row.state === 'free'
    )
      throw Error('Stale owner')
    const now = Date.now()
    if (
      (step === 'warm' && (row.state !== 'creating' || !remoteId)) ||
      (step === 'leased' && row.state !== 'warm') ||
      (step === 'free' && row.state !== 'deleting')
    )
      throw Error('Invalid lease transition')
    if (step === 'free') {
      const cost = Math.ceil((now - row.started!) / 1000) * cpu
      const budget = await ledger(ctx, row.day!)
      await ctx.db.patch('budget', budget._id, {
        cpuSeconds: budget.cpuSeconds + cost,
        cpuReserved: budget.cpuReserved - row.reserved!,
      })
      await ctx.db.replace('sandboxes', id, {
        slot: row.slot,
        cpu,
        generation,
        state: 'free',
        lastUsed: now,
      })
      return cost
    }
    await ctx.db.patch('sandboxes', id, {
      state: step,
      remoteId: remoteId ?? row.remoteId,
      lastUsed: now,
      expires: step === 'quarantined' ? now : row.expires,
    })
    return 0
  },
})
