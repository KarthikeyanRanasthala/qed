import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

const n = v.float64(),
  s = v.string(),
  b = v.boolean(),
  file = v.id('_storage'),
  opt = v.optional
const player = v.id('players'),
  attack = v.id('attacks'),
  run = v.id('runs')
export const vector = v.array(n)
export const family = v.union(
  v.literal('rose'),
  v.literal('curtain'),
  v.literal('fan'),
  v.literal('lattice'),
  v.literal('orbital'),
  v.literal('vortex'),
)
export const proof = v.object({
  frames: n,
  marginPx: n,
  closest: n,
  narrowest: n,
  narrowestFrame: n,
  peak: n,
  idleHit: n,
  riverBytes: n,
  elapsedMs: n,
})
export const failure = v.object({
  reason: v.union(
    v.literal('no-path'),
    v.literal('idle'),
    v.literal('trivial-escape'),
    v.literal('syntax'),
    v.literal('budget'),
    v.literal('diversity'),
    v.literal('payload'),
    v.literal('replay'),
    v.literal('timeout'),
  ),
  frame: opt(n),
  lastCount: opt(n),
  lastBounds: opt(v.array(n)),
  detail: s,
})
export const slot = v.union(
  v.literal('prove0'),
  v.literal('prove1'),
  v.literal('prove2'),
  v.literal('prove3'),
  v.literal('prove4'),
  v.literal('prove5'),
  v.literal('verify0'),
  v.literal('evolve0'),
)
export const files = { timeline: file, witness: file, counts: file, river: file }
export default defineSchema({
  players: defineTable({
    sessionHash: s,
    handle: s,
    fingerprint: vector,
    samples: n,
    deaths: n,
    recent: v.array(attack),
    bag: opt(v.array(family)),
    assigned: opt(v.array(family)),
    owner: opt(v.id('owners')),
    current: opt(attack),
    next: opt(attack),
  }).index('by_session', ['sessionHash']),
  attacks: defineTable({
    number: n,
    title: s,
    family,
    motif: s,
    author: v.union(v.literal('seed'), v.literal('architect'), v.literal('evolve')),
    owner: opt(player),
    parents: v.array(attack),
    code: s,
    scoreJson: opt(s),
    lift: opt(n),
    quadrant: opt(n),
    quadrantLift: opt(n),
    novelty: opt(n),
    codeHash: s,
    version: s,
    proofHash: s,
    proof,
    ...files,
    dangerVec: vector,
    matchVec: vector,
    status: v.union(
      v.literal('proven'),
      v.literal('legendary'),
      v.literal('retired'),
      v.literal('review'),
    ),
  })
    .index('by_number', ['number'])
    .index('by_hash', ['proofHash'])
    .index('by_code', ['codeHash'])
    .index('by_status', ['status'])
    .vectorIndex('by_danger', {
      vectorField: 'matchVec',
      dimensions: 24,
      filterFields: ['status', 'family'],
    }),
  runs: defineTable({
    player,
    attack,
    nonce: s,
    version: s,
    proofHash: s,
    inputs: v.union(file, v.bytes()),
    inputsHash: s,
    claimedFrames: n,
    claimedClear: b,
    verified: v.union(v.literal('pending'), v.literal('ok'), v.literal('failed')),
    survivedFrames: opt(n),
    cleared: opt(b),
    verifiedAt: opt(n),
    retries: opt(n),
    failure: opt(s),
    shareId: opt(s),
    sharedLog: opt(v.bytes()),
    workId: opt(s),
    fingerprint: opt(vector),
  })
    .index('by_nonce', ['player', 'nonce'])
    .index('by_attack', ['attack', 'verified'])
    .index('by_player', ['player'])
    .index('by_verified', ['verified', 'verifiedAt'])
    .index('by_share', ['shareId'])
    .index('by_player_share', ['player', 'shareId']),
  firstClears: defineTable({ attack, player, run, at: n }).index('by_attack', ['attack']),
  owners: defineTable({
    player,
    day: s,
    workId: opt(s),
    commission: opt(v.id('commissions')),
    reserved: n,
    expires: n,
    ready: opt(n),
    done: opt(b),
    lease: opt(v.id('sandboxes')),
    generation: opt(n),
  })
    .index('by_player', ['player'])
    .index('by_done', ['done'])
    .index('by_idle', ['commission', 'done', 'expires']),
  commissions: defineTable({
    owner: opt(v.id('owners')),
    finished: opt(n),
    fallbackAt: opt(n),
    dispatched: opt(n),
    reason: opt(s),
    tokens: opt(n),
    test: opt(s),
    parents: opt(v.array(attack)),
    history: opt(v.array(attack)),
    searched: opt(b),
    vectorMatches: opt(n),
    fromVector: opt(b),
    player,
    nonce: s,
    family,
    profile: vector,
    version: s,
    workId: opt(s),
    draftCount: n,
    status: v.union(
      v.literal('queued'),
      v.literal('writing'),
      v.literal('proving'),
      v.literal('ready'),
      v.literal('library'),
      v.literal('failed'),
    ),
    deadline: n,
    selected: opt(attack),
    late: opt(attack),
    lease: opt(v.id('sandboxes')),
  })
    .index('by_nonce', ['player', 'nonce'])
    .index('by_player', ['player'])
    .index('by_status', ['status', 'deadline']),
  drafts: defineTable({
    commission: v.id('commissions'),
    ordinal: n,
    streamId: s,
    nextChunk: n,
    firstChunk: opt(n),
    code: s,
    status: v.union(
      v.literal('writing'),
      v.literal('proving'),
      v.literal('proven'),
      v.literal('rejected'),
      v.literal('error'),
    ),
    failure: opt(failure),
    counts: opt(file),
    countBytes: opt(v.bytes()),
    elapsedMs: opt(n),
    quadrant: opt(n),
    quadrantLift: opt(n),
    targeting: opt(n),
    baseline: opt(n),
    lift: opt(n),
    novelty: opt(n),
    proofHash: opt(s),
  }).index('by_commission', ['commission', 'ordinal']),
  sandboxes: defineTable({
    slot,
    cpu: n,
    generation: n,
    state: v.union(
      v.literal('free'),
      v.literal('creating'),
      v.literal('warm'),
      v.literal('leased'),
      v.literal('deleting'),
      v.literal('quarantined'),
    ),
    name: opt(s),
    remoteId: opt(s),
    job: opt(s),
    expires: opt(n),
    lastUsed: n,
    day: opt(s),
    reserved: opt(n),
    started: opt(n),
  })
    .index('by_slot', ['slot'])
    .index('by_expiry', ['state', 'expires']),
  budget: defineTable({
    day: s,
    commissions: n,
    tokensReserved: n,
    tokensUsed: n,
    cpuSeconds: n,
    cpuReserved: n,
    peak: opt(n),
    totalReserved: opt(n),
  }).index('by_day', ['day']),
  sequences: defineTable({ key: v.literal('lemma'), next: n }).index('by_key', ['key']),
  // Separate from exact live counts. The hourly rollup is a bounded, durable checkpoint.
  rollups: defineTable({ attack, at: n, kills: n, clears: n }).index('by_attack', ['attack']),
})
