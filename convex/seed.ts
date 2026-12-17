'use node'
import { compile, lemmas, solve, proofHash, gzipRiver, FRAMES, CELL } from '@qed/engine'
import hashes from '../packages/qed-engine/test/proofs.json'
import { internalAction } from './_generated/server'
import type { Id } from './_generated/dataModel'
import { internal } from './_generated/api'
export const install = internalAction({
  args: {},
  handler: async (ctx): Promise<{ created: number; total: number }> => {
    await ctx.runMutation(internal.sandboxes.init, {})
    let created = 0
    for (const [index, lemma] of lemmas.entries()) {
      const hash = hashes[lemma.id as keyof typeof hashes]
      if (await ctx.runQuery(internal.library.existing, { hash })) continue
      const start = Date.now(),
        p = solve(compile(lemma.score))
      if (p.status !== 'PROVEN' || (await proofHash(p)) !== hash || p.idleHit === null)
        throw Error('Seed proof mismatch')
      const elapsedMs = Date.now() - start
      const river = await gzipRiver(p.river)
      const staged: Id<'_storage'>[] = []
      async function store(data: Uint8Array) {
        const id = await ctx.storage.store(
          new Blob([Uint8Array.from(data)], { type: 'application/octet-stream' }),
        )
        staged.push(id)
        return id
      }
      try {
        const timeline = await store(new TextEncoder().encode(JSON.stringify(p.events)))
        const witness = await store(new Uint8Array(Uint16Array.from(p.path.flat()).buffer))
        const counts = await store(new Uint8Array(p.counts.buffer))
        if (
          await ctx.runMutation(internal.library.publish, {
            index,
            hash,
            dangerVec: p.dangerVec,
            timeline,
            witness,
            counts,
            river: await store(river),
            proof: {
              frames: FRAMES,
              marginPx: p.verification.margin,
              closest: p.verification.closest,
              narrowest: p.narrowest.cells * CELL,
              narrowestFrame: p.narrowest.frame,
              peak: p.peak,
              idleHit: p.idleHit,
              riverBytes: river.length,
              elapsedMs,
            },
          })
        )
          created++
      } catch (e) {
        const saved = await ctx.runQuery(internal.library.existing, { hash })
        for (const id of staged)
          if (!saved || !Object.values(saved).includes(id)) await ctx.storage.delete(id).catch(() => {})
        throw e
      }
    }
    return { created, total: lemmas.length }
  },
})
