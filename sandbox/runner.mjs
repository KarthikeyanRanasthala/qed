import { readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { interpret } from './interpret.mjs'
import {
  motif,
  encodeRiver,
  compile,
  solve,
  proofHash,
  gzipRiver,
  MAX_LOG,
  MAX_RIVER_BYTES,
} from '@qed/engine'
import { verifyRun } from './verifyRun.mjs'

// No interpolated shell arguments. One fresh, memory-limited Node process per job.
// The launcher imposes a Linux RLIMIT_CPU, independently of the wall deadline.
function read(file, limit) {
  if (statSync(file).size > limit) throw Error('payload')
  return readFileSync(file)
}
async function run() {
  if (process.version !== 'v24.17.0') throw Error('version')
  const mode = process.argv[2]
  if (mode === 'verifyRun') {
    const job = JSON.parse(read('job.json', 2048))
    const events = JSON.parse(read('timeline', 2_000_000))
    return await verifyRun(events, read('log', MAX_LOG), job)
  }
  if (mode === 'compose') {
    const { source, family, ordinal, history } = JSON.parse(read('draft.json', 56000))
    if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > 3) throw Error('index')
    const dir = 'draft-' + ordinal
    mkdirSync(dir)
    process.chdir(dir)
    const start = performance.now()
    let stage = 'syntax'
    try {
      const score = interpret(source, family)
      const emitted = motif(score)
      if (history.includes(emitted))
        return {
          failure: {
            reason: 'diversity',
            detail: 'Repeated combination: ' + emitted + '. Choose an unused combination.',
          },
        }
      const events = compile(score)
      stage = 'budget'
      const p = solve(events)
      const elapsedMs = performance.now() - start
      if (p.status === 'FALSE_WITNESS')
        return { failure: { reason: 'replay', detail: 'Exact replay failed.' } }
      const counts = Buffer.from(p.counts.buffer)
      if (p.status === 'REJECTED') {
        const c = p.counterexample
        return {
          score,
          elapsedMs,
          counts: counts.toString('base64'),
          failure: {
            reason: p.reason,
            frame: c?.frame ?? (p.reason === 'idle' ? 360 : 1199),
            lastCount: c?.last?.count,
            lastBounds: c?.last?.bounds,
            detail: p.routes
              ? p.routes.join('; ') +
                ' survives all 1,200 ticks. Sweep these stopping points with longer-lived shots.'
              : c
                ? 'Open a gap in the last surviving band before this frame.'
                : 'Cross START (194,386) by tick 360.',
          },
        }
      }
      stage = 'payload'
      const river = await gzipRiver(p.river)
      if (p.idleHit === null || p.idleHit > 360 || river.length > 150000) throw Error('certificate')
      const digests = {}
      for (const [name, bytes] of Object.entries({
        timeline: Buffer.from(JSON.stringify(events)),
        counts,
        witness: Buffer.from(Uint16Array.from(p.path.flat()).buffer),
        river,
      })) {
        writeFileSync(name, bytes)
        digests[name] = createHash('sha256')
          .update(name === 'river' ? encodeRiver(p.river) : bytes)
          .digest('hex')
      }
      return { score, proofHash: await proofHash(p), digests, elapsedMs, riverBytes: river.length }
    } catch (e) {
      const detail = String(e.message).slice(0, 140)
      return { failure: { reason: stage, detail } }
    }
  }
  if (mode !== 'prove') throw Error('mode')
  const queue = JSON.parse(read('scores.json', 12 * 8192))
  const i = queue.index
  if (!Number.isInteger(i) || i < 0 || i >= 12) throw Error('index')
  const score = queue.scores[i]
  if (Buffer.byteLength(JSON.stringify(score)) > 8192) throw Error('score')
  const events = compile(score)
  const proof = solve(events)
  if (proof.status !== 'PROVEN')
    return { rejected: proof.status === 'REJECTED' ? proof.reason : 'replay', routes: proof.routes }
  const river = await gzipRiver(proof.river)
  if (river.length > MAX_RIVER_BYTES || proof.idleHit === null || proof.idleHit > 360)
    throw Error('certificate')
  const dir = 'proof-' + i
  mkdirSync(dir)
  const blobs = {
    timeline: Buffer.from(JSON.stringify(events)),
    counts: Buffer.from(proof.counts.buffer),
    witness: Buffer.from(Uint16Array.from(proof.path.flat()).buffer),
    river,
  }
  const digests = {}
  for (const [name, bytes] of Object.entries(blobs)) {
    writeFileSync(dir + '/' + name, bytes)
    digests[name] = createHash('sha256').update(bytes).digest('hex')
  }
  writeFileSync('scores.json', JSON.stringify({ ...queue, index: i + 1 }))
  return {
    proofHash: await proofHash(proof),
    digests,
    riverBytes: river.length,
    margin: proof.verification.margin,
    idle: proof.idleHit,
  }
}
try {
  console.log(JSON.stringify({ ok: true, value: await run() }))
} catch {
  console.log(JSON.stringify({ ok: false }))
}
