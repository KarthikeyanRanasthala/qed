'use node'
import { Agent } from '@mastra/core/agent'
import { noopLogger } from '@mastra/core/logger'
import { v } from 'convex/values'
import type { Sandbox } from '@daytonaio/sdk'
import { setTimeout as delay } from 'node:timers/promises'
import { env, internalAction, type ActionCtx } from '../_generated/server'
import { internal } from '../_generated/api'
import { withBox } from '../daytona'
import { brief, instructions } from './brief'
import { provider, providerDiagnostic, route } from './provider'
import { adjudicate, proveTool, type Job, type Result } from './tools/prove'
import { writer } from './stream'

type Outcome = { tokens: number; reason: string }
async function compose(ctx: ActionCtx, ready: Promise<Sandbox | null>, job: Job): Promise<Outcome> {
  const { c } = job,
    commission = c._id
  const config = route(env.LLM_BASE_URL, env.ARCHITECT_MODEL)
  const model = provider(
    config,
    env.LLM_API_KEY,
    c.test === 'outage'
      ? async () => {
          throw Error('Provider disconnected')
        }
      : fetch,
  )
  const { message, required, available } = brief(
    c.family,
    c.profile,
    job.recent.map((s) => s.motif),
    Number.parseInt(c.nonce.slice(-6), 16) || 0,
    job.titles,
  )
  let feedback = '',
    tokens = 0,
    submit!: (source: string) => Promise<Result>
  const agent = new Agent({
    id: 'architect',
    name: 'Architect',
    instructions,
    model,
    tools: { prove: proveTool((source) => submit(source)) },
  })
  // The default Mastra logger also prints the raw provider response on stream failure.
  agent.__setLogger(noopLogger)
  for (let attempt = 1; attempt <= 3; attempt++) {
    const remaining = c.deadline + 5000 - Date.now()
    if (remaining < 500) return { tokens, reason: 'timeout' }
    const { draft, streamId, ordinal } = await ctx.runMutation(internal.commission.begin, { commission })
    const channel = writer((index, text, final) =>
      ctx
        .runMutation(internal.commission.chunk, { commission, draft, streamId, index, text, final })
        .then(() => {}),
    )
    let pending: Promise<Result> | undefined,
      source = '',
      id = ''
    submit = (code) => {
      if (pending) return Promise.resolve({ accepted: false })
      source = code
      pending = channel.finish(source).then(async () => {
        const box = await ready
        if (!box || Date.now() >= c.deadline + 5000) throw Error('Prover unavailable')
        return adjudicate(ctx, box, job, draft, ordinal, source)
      })
      return pending
    }
    const drill =
      c.test === 'repair' && attempt === 1
        ? '\nCounterexample drill. Intentionally place an additional ring({x:194,y:386,n:8,every:200,until:1,speed:2}) at the spawn point on tick zero. The prover must diagnose this. Include it as written.'.replace(
            'ring({x:194,y:386,n:8,',
            c.family === 'curtain' ? 'cross({x:194,y:386,' : 'ring({x:194,y:386,n:8,',
          )
        : ''
    const parents = c.parents
      ? '\nEvolve the following parent silhouettes, changing their multiset: ' +
        JSON.stringify(job.recent.map((r) => r.score)).slice(0, 1400)
      : ''
    let reported = false
    const report = (error: unknown) => {
      if (reported) return
      reported = true
      console.warn('Architect provider error', {
        adapter: config.native ? 'anthropic' : 'openai-compatible',
        attempt,
        ...providerDiagnostic(error),
      })
    }
    try {
      const output = await agent.stream(message + parents + feedback + drill, {
        onError: ({ error }) => report(error),
        toolChoice: 'auto',
        maxSteps: 1,
        modelSettings: { maxOutputTokens: 1500, maxRetries: 0 },
        abortSignal: AbortSignal.timeout(Math.min(8500, remaining)),
        ...(config.native
          ? { providerOptions: { anthropic: { effort: 'low', thinking: { type: 'adaptive' } } } }
          : {}),
      })
      for await (const part of output.fullStream) {
        if (part.type === 'error') report(part.payload.error)
        if (part.type === 'tool-call-delta') {
          id ||= part.payload.toolCallId
          if (id === part.payload.toolCallId) channel.delta(part.payload.argsTextDelta)
        }
      }
      const usage = await output.usage
      tokens += usage.totalTokens || 5000
      if (!pending && !reported)
        console.warn('Architect missing proof call', { attempt, code: 'no_tool_call' })
    } catch (error) {
      report(error)
      tokens += 5000
      // Await any in-flight verifier below before its owner can delete the sandbox.
    }
    if (!pending) {
      channel.stop()
      if (attempt === 3 || c.test === 'outage' || Date.now() + 1500 >= c.deadline + 5000)
        return { tokens, reason: 'provider' }
      await ctx.runMutation(internal.commission.interrupted, { commission, draft })
      continue
    }
    const result = await pending
    channel.stop()
    if (result.accepted) return { tokens, reason: 'proven' }
    if (result.failure?.reason === 'replay') return { tokens, reason: 'engine incident' }
    feedback =
      '\nCorrect only the failed constraint. Submit the complete revised score.\n' +
      source.slice(0, 2400) +
      '\nExact prover feedback ' +
      JSON.stringify(result.failure) +
      (result.failure?.reason === 'diversity' && required
        ? '\nUnused combinations: ' +
          available.join(' OR ') +
          '. Use exactly ' +
          required +
          ' in order. Count duplicate calls.'
        : '') +
      (result.failure?.reason === 'no-path' && result.failure.frame === 0
        ? '\nCheck for a volley born at START. Remove it or move its origin well above START so the first crossing happens later.'
        : result.failure?.reason === 'syntax'
          ? '\nCheck every part. Replace any wave on a constant-only field (e.g. radius or phase) with its numeric base value. Only x, y, angle and gap can use wave().'
          : '')
  }
  return { tokens, reason: 'attempt limit' }
}
export const run = internalAction({
  args: { owner: v.id('owners') },
  handler: async (ctx, { owner }): Promise<Outcome> => {
    const initial = await ctx.runQuery(internal.commission.job, { owner })
    if (!initial) return { tokens: 0, reason: 'expired' }
    const queued = !initial.waiting && initial.c.reason === 'busy'
    let wake!: (ok: boolean) => void
    const reserved = new Promise<boolean>((resolve) => {
      wake = resolve
    })
    let bind!: (box: Sandbox | null) => void
    const ready = new Promise<Sandbox | null>((resolve) => {
      bind = resolve
    })
    let failed = false
    // Start the stream during provisioning, including when a player claims
    // an idle worker mid-boot. A speculative hold never calls the model.
    const writing = (async (): Promise<Outcome> => {
      let job: typeof initial | null = initial
      if (queued) {
        // Saturated jobs already have a playable match. Do not spend tokens
        // or start their proof clock until the slot is actually reserved.
        if (!(await reserved)) return { tokens: 0, reason: 'expired' }
        await ctx.runMutation(internal.commission.dispatchQueued, { owner })
        job = await ctx.runQuery(internal.commission.job, { owner })
      }
      while (job?.waiting && !failed) {
        await delay(350)
        job = await ctx.runQuery(internal.commission.job, { owner })
      }
      if (!job || job.waiting || failed) return { tokens: 0, reason: 'expired' }
      return compose(ctx, ready, job)
    })()
    // Observe early failures while the sandbox is still starting.
    writing.catch(() => {})
    try {
      const { value } = await withBox(
        ctx,
        !initial.waiting && initial.c.parents ? 'evolve0' : 'prove',
        'architect-' + owner,
        async (box, lease) => {
          await ctx.runMutation(internal.commission.bind, {
            owner,
            slot: lease.id,
            generation: lease.generation,
          })
          bind(box)
          // The lease survives every in-flight verifier, even after model cancellation.
          return await writing
        },
        queued ? { until: initial.c.deadline + 5000, reserved: () => wake(true) } : undefined,
      )
      return value
    } finally {
      failed = true
      wake(false)
      bind(null)
      await writing.catch(() => {})
    }
  },
})
