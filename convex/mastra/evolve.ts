'use node'
import { createStep, createWorkflow } from '@mastra/core/workflows'
import { z } from 'zod'
import { internalAction } from '../_generated/server'
import { internal } from '../_generated/api'

// The transaction checks the idle window and the two parents together.
// The queued owner does the actual generation, certification and lease cleanup.
export const nightly = internalAction({
  args: {},
  handler: async (ctx): Promise<boolean> => {
    const inputSchema = z.object({}),
      outputSchema = z.object({ queued: z.boolean() })
    const enqueue = createStep({
      id: 'pair-proven-parents',
      inputSchema,
      outputSchema,
      execute: async () => ({ queued: !!(await ctx.runMutation(internal.evolution.propose, {})) }),
    })
    const workflow = createWorkflow({ id: 'nightly-evolution', inputSchema, outputSchema })
      .then(enqueue)
      .commit()
    const run = await workflow.createRun()
    const result = await run.start({ inputData: {} })
    if (result.status !== 'success') throw Error('Evolution workflow failed')
    return result.result.queued
  },
})
