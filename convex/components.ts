import { proverCount } from './capacity'
import { Workpool } from '@convex-dev/workpool'
import { RateLimiter, HOUR, DAY, MINUTE } from '@convex-dev/rate-limiter'
import { TableAggregate } from '@convex-dev/aggregate'
import { PersistentTextStreaming } from '@convex-dev/persistent-text-streaming'
import { components } from './_generated/api'
import type { DataModel, Id } from './_generated/dataModel'
export const proverPool = new Workpool(components.proverPool, {
  maxParallelism: proverCount,
  retryActionsByDefault: false,
})
export const verifyPool = new Workpool(components.verifyPool, {
  maxParallelism: 1,
  retryActionsByDefault: false,
})
export const limits = new RateLimiter(components.rateLimiter, {
  commission: { kind: 'fixed window', period: HOUR, rate: 3, start: 0 },
  global: { kind: 'fixed window', period: DAY, rate: 150, start: 0 },
  // Fast local physics is independent of the one-slot paid clear queue.
  submitDeath: { kind: 'token bucket', rate: 600, period: MINUTE, capacity: 120, shards: 60 },
  // One verifier handles about six runs per minute. Allow a short burst across sessions.
  submitRun: { kind: 'token bucket', rate: 6, period: MINUTE, capacity: 12 },
  submit: { kind: 'token bucket', rate: 12, period: MINUTE, capacity: 8 },
})
export const ranks = new TableAggregate<{
  Namespace: Id<'attacks'>
  Key: [boolean, number]
  DataModel: DataModel
  TableName: 'runs'
}>(components.aggregate, {
  name: 'scores',
  namespace: (r) => r.attack,
  sortKey: (r) => [r.cleared!, r.survivedFrames!],
})
export const streams = new PersistentTextStreaming(components.persistentTextStreaming)
