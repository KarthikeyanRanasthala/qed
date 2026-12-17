'use node'
import { Daytona, type Sandbox } from '@daytonaio/sdk'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { v } from 'convex/values'
import { matchVector, lemmas, compile, solve, proofHash, encodeRiver, replay } from '@qed/engine'
import { internalAction, env, type ActionCtx } from './_generated/server'
import type { Id } from './_generated/dataModel'
import { internal } from './_generated/api'
import type { Lease } from './sandboxes'
import type { sizes } from './capacity'
import { hash, packed } from '../sandbox/dist/packed'
import golden from '../packages/qed-engine/test/proofs.json'

const image = 'node@sha256:5d33add4a73ccf344c582ccb0cf5c7adb26596b3e82e9cfc859e75febc7843c4'
const runtime = gunzipSync(Buffer.from(packed, 'base64'))
const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')
function client() {
  if (!env.DAYTONA_API_KEY || !env.QED_OWNER) throw Error('Referee disabled')
  return new Daytona({
    apiKey: env.DAYTONA_API_KEY,
    target: 'us',
    requestTimeoutMs: 15000,
    otelEnabled: false,
  })
}
const owned = (box: Sandbox) =>
  box.labels?.qedOwner === env.QED_OWNER &&
  box.labels.project === 'qed' &&
  /^qed-(prove[0-2]|evolve0|verify0)-[a-f0-9-]{36}$/.test(box.name)
async function list(daytona: Daytona) {
  const boxes: Sandbox[] = []
  for await (const b of daytona.list()) boxes.push(b)
  return boxes
}
async function inventory(daytona: Daytona) {
  const boxes = await list(daytona)
  return {
    count: boxes.length,
    states: boxes.map((b) => b.state ?? 'unknown'),
    cpu: boxes.reduce((n, b) => n + b.cpu, 0),
    running: boxes.filter((b) => ['started', 'running'].includes(b.state ?? '')).length,
  }
}
export const audit = internalAction({
  args: {},
  handler: async () => {
    const d = client()
    try {
      const snapshot = await d.snapshot.list({ limit: 100 })
      return {
        ...(await inventory(d)),
        snapshotCount: snapshot.total,
        snapshotCpu: snapshot.items.map((i) => i.cpu),
        image,
        hash,
      }
    } catch {
      throw Error('Inventory unavailable')
    }
  },
})

async function destroy(ctx: ActionCtx, daytona: Daytona, lease: Lease, box?: Sandbox) {
  const change = internal.sandboxes.transition
  try {
    await ctx.runMutation(change, { ...lease, step: 'deleting' }).catch(() => {})
    // A lost CREATE response can still leave a running machine.
    if (!box)
      for (let attempt = 0; attempt < 3 && !box; attempt++) {
        box = (await list(daytona)).find((b) => b.name === lease.name && owned(b))
        if (!box) await delay(650)
      }
    if (!box || box.name !== lease.name || !owned(box)) throw Error('Ambiguous allocation')
    await daytona.delete(box, 60, true)
    for (let attempt = 0; ; attempt++) {
      if (!(await list(daytona)).some((b) => b.id === box!.id || b.name === lease.name)) break
      if (attempt === 10) throw Error('Missing deletion confirmation')
      await delay(750)
    }
    return await ctx.runMutation(change, { ...lease, step: 'free' })
  } catch {
    await ctx.runMutation(change, { ...lease, step: 'quarantined' }).catch(() => {})
    throw Error('Lease quarantined')
  }
}
const boot = 'cd /tmp && /usr/local/bin/node --version && sha256sum runner.mjs'
const commands = {
  prove:
    'cd /tmp && ulimit -t 2 && exec /usr/bin/timeout 6 /usr/local/bin/node --max-old-space-size=32 runner.mjs prove',
  verifyRun:
    'cd /tmp && ulimit -t 2 && exec /usr/bin/timeout 6 /usr/local/bin/node --max-old-space-size=32 runner.mjs verifyRun',
}
async function exec(box: Sandbox, cmd: string) {
  const response = await box.process.executeCommand(cmd, undefined, undefined, 10)
  if (response.exitCode !== 0 || response.result.length > 8192) throw Error('Runner execution failed')
  return response.result.trim()
}
async function upload(box: Sandbox, files: Record<string, Buffer>) {
  await box.fs.uploadFiles(
    Object.entries(files).map(([name, source]) => ({ source, destination: '/tmp/' + name })),
    30,
  )
}
async function withBox<T>(
  ctx: ActionCtx,
  slot: keyof typeof sizes | 'prove',
  job: string,
  work: (box: Sandbox, lease: Lease) => Promise<T>,
) {
  const daytona = client(),
    seen = Date.now()
  let inventory
  try {
    inventory = (await list(daytona)).map((b) => ({ name: b.name, cpu: b.cpu, owned: owned(b) }))
  } catch {
    throw Error('Inventory unavailable')
  }
  const lease: Lease = await ctx.runMutation(internal.sandboxes.reserve, { slot, job, seen, inventory })
  let box: Sandbox | undefined,
    stage = 'create',
    value: T,
    cost = 0,
    readyMs = 0
  const start = Date.now()
  try {
    box = await daytona.create(
      {
        name: lease.name,
        target: 'us',
        image,
        language: 'javascript',
        resources: { cpu: lease.cpu, memory: 2, disk: 3 },
        networkBlockAll: true,
        ephemeral: true,
        autoStopInterval: 3,
        labels: {
          project: 'qed',
          qedOwner: env.QED_OWNER!,
          slot: lease.name.split('-')[1],
          generation: String(lease.generation),
        },
      },
      { timeout: 100 },
    )
    stage = 'isolation'
    if (
      box.target !== 'us' ||
      !box.networkBlockAll ||
      box.cpu !== lease.cpu ||
      box.autoDeleteInterval !== 0 ||
      box.autoStopInterval !== 3 ||
      !owned(box)
    )
      throw Error()
    stage = 'upload'
    await upload(box, { 'runner.mjs': runtime })
    stage = 'runtime'
    const version = await exec(box, boot)
    if (version !== 'v24.17.0\n' + hash + '  runner.mjs') throw Error()
    await ctx.runMutation(internal.sandboxes.transition, { ...lease, step: 'warm', remoteId: box.id })
    readyMs = Date.now() - start
    await ctx.runMutation(internal.sandboxes.transition, { ...lease, step: 'leased' })
    stage = 'execute'
    value = await work(box, lease)
  } catch (e) {
    const reason =
      e instanceof Error &&
      ['Parity', 'River mismatch', 'Artifact mismatch', 'Runner execution failed'].includes(e.message)
        ? e.message
        : ''
    if (job !== 'forced-error') console.error('Failed stage', stage, reason)
    throw Error('Daytona ' + stage + ' failed ' + reason)
  } finally {
    cost = await destroy(ctx, daytona, lease, box)
  }
  return {
    value,
    readyMs,
    cpuSeconds: cost,
    cpu: lease.cpu,
    region: 'us',
    networkBlockAll: true,
    node: '24.17.0',
  }
}
export const calibrate = internalAction({
  args: {},
  handler: async (ctx) => {
    return await withBox(ctx, 'prove0', 'calibration', async (box) => {
      const snapshots = []
      await upload(box, {
        'scores.json': Buffer.from(JSON.stringify({ index: 0, scores: lemmas.map((l) => l.score) })),
      })
      for (const [index, lemma] of lemmas.entries()) {
        const start = performance.now()
        const result = JSON.parse(await exec(box, commands.prove))
        const ms = performance.now() - start
        const p = solve(compile(lemma.score))
        if (
          !result.ok ||
          p.status !== 'PROVEN' ||
          !replay(p.events, p.path).ok ||
          result.value.proofHash !== golden[lemma.id as keyof typeof golden] ||
          (await proofHash(p)) !== result.value.proofHash
        )
          throw Error('Parity')
        const river = await box.fs.downloadFile('/tmp/proof-' + index + '/river', 15)
        if (
          river.length !== result.value.riverBytes ||
          river.length > 150000 ||
          sha(gunzipSync(river, { maxOutputLength: 1000000 })) !== sha(encodeRiver(p.river))
        )
          throw Error('River mismatch')
        const digests = {
          timeline: sha(JSON.stringify(p.events)),
          counts: sha(new Uint8Array(p.counts.buffer)),
          witness: sha(new Uint8Array(Uint16Array.from(p.path.flat()).buffer)),
          river: sha(river),
        }
        for (const [key, digest] of Object.entries(digests))
          if (result.value.digests[key] !== digest) throw Error('Artifact mismatch')
        snapshots.push({
          id: lemma.id,
          hash: result.value.proofHash,
          ms: +ms.toFixed(2),
          bytes: result.value.riverBytes,
        })
      }
      return snapshots
    })
  },
})
export const forcedError = internalAction({
  args: {},
  handler: async (ctx) => {
    let reached = false
    try {
      await withBox(ctx, 'verify0', 'forced-error', async () => {
        reached = true
        throw Error('forced')
      })
    } catch (e) {
      if (!reached || !(e instanceof Error) || e.message.trim() !== 'Daytona execute failed')
        throw Error('Cleanup test failed')
    }
    return { reached, ...(await inventory(client())) }
  },
})
export const reap = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!env.QED_OWNER || !env.DAYTONA_API_KEY) return
    const daytona = client(),
      now = Date.now()
    const boxes = await list(daytona).catch(() => {
      throw Error('Reaper inventory unavailable')
    })
    const status = await ctx.runQuery(internal.sandboxes.status, {
      day: new Date(now).toISOString().slice(0, 10),
    })
    for (const row of status.slots) {
      if (!row.name || row.state === 'free' || (row.expires ?? Infinity) > now) continue
      const lease = { id: row._id, name: row.name, cpu: row.cpu, generation: row.generation }
      const box = boxes.find((b) => owned(b) && b.name === row.name)
      if (box) {
        try {
          await destroy(ctx, daytona, lease, box)
        } catch {
          console.error('Unresolved Daytona lease', row.slot)
        }
      } else if (
        (row.remoteId && !boxes.some((b) => b.id === row.remoteId || b.name === row.name)) ||
        now - row.started! > 360000
      ) {
        await ctx.runMutation(internal.sandboxes.transition, { ...lease, step: 'deleting' })
        await ctx.runMutation(internal.sandboxes.transition, { ...lease, step: 'free' })
      }
    }
    for (const box of boxes) {
      if (!owned(box) || status.slots.some((s) => s.name === box.name)) continue
      if (box.createdAt && now - new Date(box.createdAt).getTime() > 360000)
        await daytona.delete(box, 60, true).catch(() => {
          console.error('Unresolved owned sandbox')
        })
    }
  },
})

type Verdict = { survivedFrames: number; cleared: boolean; fingerprint: number[] }
export const verify = internalAction({
  args: { run: v.id('runs') },
  handler: async (ctx, { run }): Promise<Verdict | null> => {
    const job = await ctx.runQuery(internal.runs.job, { run })
    if (!job) return null
    const [timeline, log] = await Promise.all([
      ctx.storage.get(job.timeline),
      ctx.storage.get(job.inputs),
    ])
    if (!timeline || !log || timeline.size > 2000000 || log.size > 16384) return null
    const files = {
      timeline: Buffer.from(await timeline.arrayBuffer()),
      log: Buffer.from(await log.arrayBuffer()),
      'job.json': Buffer.from(JSON.stringify(job.meta)),
    }
    if (sha(files.log) !== job.meta.inputsHash) return null
    const checked = await withBox(ctx, 'verify0', 'run-' + run, async (box) => {
      await upload(box, files)
      const result = JSON.parse(await exec(box, commands.verifyRun))
      return result.ok ? result.value : null
    })
    return checked.value
  },
})

export const recertify = internalAction({
  args: { commission: v.id('commissions'), version: v.string(), profile: v.array(v.number()) },
  handler: async (
    ctx,
    { profile, ...identity },
  ): Promise<{ attack: Id<'attacks'>; hash: string } | null> => {
    const candidates = await ctx.vectorSearch('attacks', 'by_danger', {
      vector: matchVector(profile),
      limit: 24,
      filter: (q) => q.eq('status', 'legendary'),
    })
    const draft = await ctx.runMutation(internal.commission.prepare, {
      ...identity,
      ids: candidates.map((a) => a._id),
    })
    if (!draft) return null
    const { code, streamId, attack, hash } = draft
    const parts = JSON.stringify(JSON.parse(code), null, 2).match(/[^\n]*\n|[^\n]+$/g)!
    let index = 0,
      text = ''
    for (const [i, line] of parts.entries()) {
      text += line
      const final = i === parts.length - 1
      if (text.length >= 512 || final) {
        await ctx.runMutation(internal.commission.chunk, {
          ...identity,
          draft: draft.draft,
          streamId,
          index: index++,
          text,
          final,
        })
        text = ''
      }
    }
    await withBox(ctx, 'prove', 'library-' + identity.commission, async (box, lease) => {
      await ctx.runMutation(internal.commission.bind, {
        ...identity,
        slot: lease.id,
        generation: lease.generation,
      })
      await upload(box, {
        'scores.json': Buffer.from(JSON.stringify({ index: 0, scores: [JSON.parse(code)] })),
      })
      const r = JSON.parse(await exec(box, commands.prove))
      if (!r.ok || r.value.proofHash !== hash) throw Error('Parity')
    })
    return { attack, hash }
  },
})
