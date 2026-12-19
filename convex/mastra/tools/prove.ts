'use node'
import type { Sandbox } from '@daytonaio/sdk'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { compile, solve, proofHash, replay, encodeRiver, gzipRiver, CELL, type Score } from '@qed/engine'
import { internal } from '../../_generated/api'
import type { ActionCtx } from '../../_generated/server'
import type { Doc, Id } from '../../_generated/dataModel'
import { executeDraft } from '../../daytona'
import { targeting, novelty } from '../scorers'

export type Job = {
  c: Doc<'commissions'>
  titles: string[]
  seeds: number[][]
  recent: { score: Score; peak: number; motif: string }[]
}
type Failure = NonNullable<Doc<'drafts'>['failure']>
export type Result = { accepted: boolean; failure?: Failure }
const sha = (a: string | Uint8Array) => createHash('sha256').update(a).digest('hex')
const binary = (b: Uint8Array) => Uint8Array.from(b).buffer
export function proveTool(execute: (source: string) => Promise<Result>) {
  return createTool({
    id: 'prove',
    description: 'Submit a single complete JavaScript score to the isolated exact prover.',
    inputSchema: z.object({ source: z.string().min(1).max(8192) }).strict(),
    execute: ({ source }) => execute(source),
  })
}
export async function adjudicate(
  ctx: ActionCtx,
  box: Sandbox,
  job: Job,
  draft: Id<'drafts'>,
  ordinal: number,
  source: string,
): Promise<Result> {
  const { c, recent, seeds } = job,
    commission = c._id
  const value = await executeDraft(box, {
    source,
    family: c.family,
    ordinal,
    history: recent.map((r) => r.motif),
  })
  async function reject(failure: Failure, countBytes?: ArrayBuffer) {
    await ctx.runMutation(internal.commission.reject, {
      commission,
      draft,
      failure,
      countBytes,
      elapsedMs: value.elapsedMs,
    })
    return { accepted: false, failure }
  }
  if (value.failure) {
    return await reject(
      value.failure,
      value.counts ? binary(Buffer.from(value.counts, 'base64')) : undefined,
    )
  }
  // The owner accepts data only. It never imports or runs a generated program.
  const score: Score = value.score
  if (score.family !== c.family) throw Error('Family mismatch')
  const events = compile(score),
    p = solve(events)
  if (p.status === 'REJECTED' && p.reason === 'trivial-escape')
    return await reject(
      { reason: p.reason, detail: p.routes.join('; ') + ' survives all 1,200 ticks.' },
      binary(new Uint8Array(p.counts.buffer)),
    )
  if (p.status !== 'PROVEN' || !replay(events, p.path).ok || p.idleHit === null || p.idleHit > 360)
    throw Error('False witness')
  const timeline = new TextEncoder().encode(JSON.stringify(events)),
    counts = new Uint8Array(p.counts.buffer),
    witness = new Uint8Array(Uint16Array.from(p.path.flat()).buffer)
  const hash = await proofHash(p)
  if (
    hash !== value.proofHash ||
    value.riverBytes > 150000 ||
    Object.entries({ timeline, counts, witness, river: encodeRiver(p.river) }).some(
      ([k, b]) => sha(b) !== value.digests[k],
    )
  )
    throw Error('Artifact mismatch')
  const { similarity, baseline, lift, quadrant, quadrantLift } = targeting(c.profile, p.dangerVec, seeds)
  const distance = novelty(score, p, recent),
    countBytes = binary(counts)
  if (lift === null || lift <= 1 || quadrantLift === null || distance < 0.2) {
    return await reject(
      {
        reason: 'diversity',
        detail:
          distance < 0.2
            ? 'Change silhouette and primitives. Novelty ' + distance.toFixed(3)
            : 'Cosine lift ' +
              lift?.toFixed(3) +
              ' must exceed 1. Move local emitters INSIDE the hottest tiles. Aim across neighboring hot tiles. Preserve long-lived edge coverage.',
      },
      countBytes,
    )
  }
  const river = await gzipRiver(p.river)
  if (c.test === 'late') await delay(Math.max(0, c.deadline + 350 - Date.now()))
  const rejected = await ctx.runMutation(internal.commission.publish, {
    commission,
    draft,
    hash,
    scoreJson: JSON.stringify(score),
    timeline: binary(timeline),
    countBytes,
    witness: binary(witness),
    river: binary(river),
    dangerVec: p.dangerVec,
    novelty: distance,
    quadrant,
    quadrantLift,
    lift,
    targeting: similarity,
    baseline,
    proof: {
      frames: 1200,
      marginPx: p.verification.margin,
      closest: p.verification.closest,
      narrowest: p.narrowest.cells * CELL,
      narrowestFrame: p.narrowest.frame,
      peak: p.peak,
      idleHit: p.idleHit,
      riverBytes: river.length,
      elapsedMs: value.elapsedMs,
    },
  })
  if (rejected)
    return await reject(
      { reason: 'diversity', detail: rejected + ' Change rhythm and angles.' },
      countBytes,
    )
  return { accepted: true }
}
