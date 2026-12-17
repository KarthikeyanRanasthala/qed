import { v } from 'convex/values'
import { lemmas, matchVector, motif, FRAMES } from '@qed/engine'
import hashes from '../packages/qed-engine/test/proofs.json'
import { internalMutation, internalQuery } from './_generated/server'
import { sha, checkVector } from './players'
import { files, proof, vector } from './schema'

export const existing = internalQuery({
  args: { hash: v.string() },
  handler: (ctx, { hash }) =>
    ctx.db
      .query('attacks')
      .withIndex('by_hash', (q) => q.eq('proofHash', hash))
      .unique(),
})
export const publish = internalMutation({
  args: { index: v.number(), hash: v.string(), proof, dangerVec: vector, ...files },
  handler: async (ctx, { index, hash, proof, dangerVec, ...storage }) => {
    const lemma = lemmas[index]
    if (
      !lemma ||
      !Number.isInteger(index) ||
      hashes[lemma.id as keyof typeof hashes] !== hash ||
      proof.frames !== FRAMES ||
      proof.riverBytes > 150000 ||
      proof.idleHit > 360 ||
      !(proof.marginPx > 0)
    )
      throw Error('Invalid seed')
    checkVector(dangerVec)
    const existing = await ctx.db
      .query('attacks')
      .withIndex('by_number', (q) => q.eq('number', index + 1))
      .unique()
    if (existing) {
      if (existing.proofHash !== hash) throw Error('Seed conflict')
      for (const file of Object.values(storage)) await ctx.storage.delete(file)
      return false
    }
    const code = JSON.stringify(lemma.score)
    const next = await ctx.db
      .query('sequences')
      .withIndex('by_key', (q) => q.eq('key', 'lemma'))
      .unique()
    if (!next) await ctx.db.insert('sequences', { key: 'lemma', next: lemmas.length + 1 })
    await ctx.db.insert('attacks', {
      number: index + 1,
      title: lemma.title,
      family: lemma.score.family,
      motif: motif(lemma.score),
      author: 'seed',
      parents: [],
      code,
      codeHash: await sha(code),
      version: 'QED1',
      proofHash: hash,
      proof,
      ...storage,
      dangerVec,
      matchVec: matchVector(dangerVec),
      status: 'proven',
    })
    return true
  },
})
export const audit = internalQuery({
  args: {},
  handler: async (ctx) => {
    const seeds = await ctx.db.query('attacks').withIndex('by_number').take(12)
    const ids = seeds.flatMap((a) => [a.timeline, a.witness, a.counts, a.river])
    const files = await Promise.all(ids.map((id) => ctx.db.system.get('_storage', id)))
    return {
      seeds: seeds.length,
      files: files.filter(Boolean).length,
      identity: await sha(JSON.stringify(ids)),
      bytes: files.reduce((n, f) => n + (f?.size ?? 0), 0),
      valid: seeds.every(
        (a, i) =>
          a.proofHash === hashes[lemmas[i].id as keyof typeof hashes] &&
          a.matchVec.length === 24 &&
          matchVector(a.dangerVec).every((n, j) => n === a.matchVec[j]),
      ),
    }
  },
})
